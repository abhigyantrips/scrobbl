import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { buildApp } from "../src/server/app.js";
import {
  generateApiToken,
  loadOrCreateSessionSecret,
} from "../src/server/security/auth.js";
import * as schema from "../src/server/db/schema.js";

const TEST_PASSWORD = "test-admin-password-123";
const TEST_SECRET = "0123456789abcdef0123456789abcdef";

function makeTempDir(prefix = "scrobbl-auth-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

test("startup validates password and session secret lengths", async () => {
  const dir = makeTempDir();
  try {
    await assert.rejects(
      () =>
        buildApp({
          databasePath: join(dir, "short-pw.db"),
          adminPassword: "short",
          sessionSecret: TEST_SECRET,
          serveStatic: false,
        }),
      /ADMIN_PASSWORD must contain at least 12 characters/,
    );

    await assert.rejects(
      () =>
        buildApp({
          databasePath: join(dir, "short-secret.db"),
          adminPassword: TEST_PASSWORD,
          sessionSecret: "too-short",
          serveStatic: false,
        }),
      /SESSION_SECRET must contain at least 32 characters/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("loadOrCreateSessionSecret persists 0600 session.key and honors env override", async () => {
  const dir = makeTempDir();
  try {
    const dbPath = join(dir, "nested", "scrobbl.db");
    const created = await loadOrCreateSessionSecret(dbPath);
    assert.equal(created.length, 64);

    const keyPath = join(dir, "nested", "session.key");
    const mode = statSync(keyPath).mode & 0o777;
    assert.equal(mode, 0o600);

    const reloaded = await loadOrCreateSessionSecret(dbPath);
    assert.equal(reloaded, created);

    const overridden = await loadOrCreateSessionSecret(dbPath, TEST_SECRET);
    assert.equal(overridden, TEST_SECRET);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("database initializes WAL mode, foreign keys, all 9 tables, and /health", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const journalMode = app.scrobblDb.sqlite.pragma("journal_mode", {
    simple: true,
  });
  const foreignKeys = app.scrobblDb.sqlite.pragma("foreign_keys", {
    simple: true,
  });
  assert.equal(String(journalMode).toLowerCase(), "wal");
  assert.equal(foreignKeys, 1);

  const tables = (
    app.scrobblDb.sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name",
      )
      .all() as { name: string }[]
  ).map((row) => row.name);

  assert.deepEqual(tables, [
    "api_tokens",
    "app_settings",
    "artwork_cache",
    "consumption_logs",
    "game_now_playing",
    "game_sync_state",
    "media_items",
    "music_listens",
    "music_now_playing",
  ]);

  const health = await app.inject("/health");
  assert.equal(health.statusCode, 200);
  const body = health.json();
  assert.equal(body.ok, true);
  assert.equal(body.db, "ok");
  assert.equal(typeof body.uptimeSec, "number");
});

test("auth login, signed cookie, origin check, and logout lifecycle", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    publicOrigin: "https://consume.abhi.now",
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const initialMe = await app.inject("/api/auth/me");
  assert.equal(initialMe.statusCode, 200);
  assert.deepEqual(initialMe.json(), { authenticated: false });
  assert.equal(initialMe.headers["cache-control"], "no-store");

  const badBody = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { password: "" },
  });
  assert.equal(badBody.statusCode, 400);

  const wrongPw = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { password: "wrong-password-123" },
  });
  assert.equal(wrongPw.statusCode, 401);

  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { password: TEST_PASSWORD },
  });
  assert.equal(login.statusCode, 200);
  assert.deepEqual(login.json(), { ok: true });

  const setCookie = login.headers["set-cookie"] as string;
  assert.match(setCookie, /^scrobbl_session=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  assert.match(setCookie, /Secure/);

  const cookieHeader = setCookie.split(";")[0];

  const authedMe = await app.inject({
    url: "/api/auth/me",
    headers: { cookie: cookieHeader },
  });
  assert.equal(authedMe.statusCode, 200);
  assert.deepEqual(authedMe.json(), { authenticated: true });

  const tamperedMe = await app.inject({
    url: "/api/auth/me",
    headers: { cookie: `${cookieHeader}tampered` },
  });
  assert.equal(tamperedMe.statusCode, 200);
  assert.deepEqual(tamperedMe.json(), { authenticated: false });

  const unauthedLogout = await app.inject({
    method: "POST",
    url: "/api/auth/logout",
  });
  assert.equal(unauthedLogout.statusCode, 401);

  const crossOriginLogout = await app.inject({
    method: "POST",
    url: "/api/auth/logout",
    headers: {
      cookie: cookieHeader,
      origin: "https://evil.example",
    },
  });
  assert.equal(crossOriginLogout.statusCode, 403);

  const logout = await app.inject({
    method: "POST",
    url: "/api/auth/logout",
    headers: {
      cookie: cookieHeader,
      origin: "https://consume.abhi.now",
    },
  });
  assert.equal(logout.statusCode, 200);
  assert.deepEqual(logout.json(), { ok: true });
  assert.match(logout.headers["set-cookie"] as string, /scrobbl_session=;/);
});

test("login rate-limiting respects X-Forwarded-For when trustProxy is enabled and sets Secure cookies over proxied HTTPS", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    trustProxy: true,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  for (let i = 0; i < 5; i++) {
    const attempt = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "x-forwarded-for": "203.0.113.10" },
      payload: { password: "wrong-password-123" },
    });
    assert.equal(attempt.statusCode, 401);
  }

  const rateLimited = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: { "x-forwarded-for": "203.0.113.10" },
    payload: { password: TEST_PASSWORD },
  });
  assert.equal(rateLimited.statusCode, 429);

  // Different client IP behind proxy should not be blocked, and proxied HTTPS sets Secure cookie.
  const otherClient = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: {
      "x-forwarded-for": "203.0.113.20",
      "x-forwarded-proto": "https",
      host: "scrobbl.example.com",
    },
    payload: { password: TEST_PASSWORD },
  });
  assert.equal(otherClient.statusCode, 200);
  const setCookie = otherClient.headers["set-cookie"] as string;
  assert.match(setCookie, /Secure/);

  // Without PUBLIC_ORIGIN set, proxied HTTPS Origin matches automatically.
  const cookieHeader = setCookie.split(";")[0];
  const logout = await app.inject({
    method: "POST",
    url: "/api/auth/logout",
    headers: {
      cookie: cookieHeader,
      "x-forwarded-proto": "https",
      host: "scrobbl.example.com",
      origin: "https://scrobbl.example.com",
    },
  });
  assert.equal(logout.statusCode, 200);
});

test("auth guards isolate admin cookie, read token, and scrobble token scopes", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  app.get(
    "/api/_test/admin",
    { preHandler: app.authGuards.requireAdmin },
    async () => ({ scope: "admin" }),
  );
  app.get(
    "/api/_test/read",
    { preHandler: app.authGuards.requireRead },
    async () => ({ scope: "read" }),
  );
  app.post(
    "/api/_test/scrobble",
    { preHandler: app.authGuards.requireScrobble },
    async () => ({ scope: "scrobble" }),
  );

  const readToken = generateApiToken("read");
  const scrobbleToken = generateApiToken("scrobble");
  const revokedToken = generateApiToken("read");
  const now = Date.now();

  app.scrobblDb.db
    .insert(schema.apiTokens)
    .values([
      {
        id: randomUUID(),
        label: "abhi.now",
        scope: "read",
        tokenHash: readToken.hash,
        tokenPrefix: readToken.prefix,
        createdAt: now,
      },
      {
        id: randomUUID(),
        label: "Pano Scrobbler",
        scope: "scrobble",
        tokenHash: scrobbleToken.hash,
        tokenPrefix: scrobbleToken.prefix,
        createdAt: now,
      },
      {
        id: randomUUID(),
        label: "Old Read Key",
        scope: "read",
        tokenHash: revokedToken.hash,
        tokenPrefix: revokedToken.prefix,
        createdAt: now,
        revokedAt: now,
      },
    ])
    .run();

  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { password: TEST_PASSWORD },
  });
  const adminCookie = (login.headers["set-cookie"] as string).split(";")[0];

  // Unauthenticated
  assert.equal((await app.inject("/api/_test/admin")).statusCode, 401);
  assert.equal((await app.inject("/api/_test/read")).statusCode, 401);
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/_test/scrobble" }))
      .statusCode,
    401,
  );

  // Admin cookie: passes admin + read, fails scrobble
  assert.equal(
    (await app.inject({ url: "/api/_test/admin", headers: { cookie: adminCookie } }))
      .statusCode,
    200,
  );
  assert.equal(
    (await app.inject({ url: "/api/_test/read", headers: { cookie: adminCookie } }))
      .statusCode,
    200,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/_test/scrobble",
        headers: { cookie: adminCookie },
      })
    ).statusCode,
    401,
  );

  // Read token: passes read, fails admin (401) and scrobble (403)
  assert.equal(
    (
      await app.inject({
        url: "/api/_test/read",
        headers: { authorization: `Bearer ${readToken.raw}` },
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (
      await app.inject({
        url: "/api/_test/admin",
        headers: { authorization: `Bearer ${readToken.raw}` },
      })
    ).statusCode,
    401,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/_test/scrobble",
        headers: { authorization: `Token ${readToken.raw}` },
      })
    ).statusCode,
    403,
  );

  // Verify lastUsedAt updated for read token
  const storedRead = app.scrobblDb.findActiveTokenByHash(readToken.hash);
  assert.ok(storedRead?.lastUsedAt && storedRead.lastUsedAt >= now);

  // Scrobble token: passes scrobble (Token & Bearer), fails read (403) and admin (401)
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/_test/scrobble",
        headers: { authorization: `Token ${scrobbleToken.raw}` },
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/_test/scrobble",
        headers: { authorization: `Bearer ${scrobbleToken.raw}` },
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (
      await app.inject({
        url: "/api/_test/read",
        headers: { authorization: `Bearer ${scrobbleToken.raw}` },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        url: "/api/_test/admin",
        headers: { authorization: `Bearer ${scrobbleToken.raw}` },
      })
    ).statusCode,
    401,
  );

  // Revoked token rejected with 401
  assert.equal(
    (
      await app.inject({
        url: "/api/_test/read",
        headers: { authorization: `Bearer ${revokedToken.raw}` },
      })
    ).statusCode,
    401,
  );
});

test("static SPA serving returns index.html for client routes and JSON 404 for unknown API paths", async (t) => {
  const dir = makeTempDir();
  const staticDir = join(dir, "public");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(staticDir, { recursive: true });
  writeFileSync(
    join(staticDir, "index.html"),
    "<!doctype html><html><body>scrobbl-spa</body></html>",
  );

  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    serveStatic: true,
    staticRoot: staticDir,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const root = await app.inject("/");
  assert.equal(root.statusCode, 200);
  assert.match(root.body, /scrobbl-spa/);
  assert.ok(root.headers["content-security-policy"]);

  const clientRoute = await app.inject("/diary");
  assert.equal(clientRoute.statusCode, 200);
  assert.match(clientRoute.body, /scrobbl-spa/);

  const unknownAsset = await app.inject("/missing.js");
  assert.equal(unknownAsset.statusCode, 404);

  const unknownApi = await app.inject("/api/does-not-exist");
  assert.equal(unknownApi.statusCode, 404);
  assert.deepEqual(unknownApi.json(), { error: "Not found" });

  const unknownLbz = await app.inject("/apis/listenbrainz/1/unknown");
  assert.equal(unknownLbz.statusCode, 404);
  assert.deepEqual(unknownLbz.json(), { error: "Not found" });
});

test("real Phase 2 routes enforce strict token scope isolation", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const readToken = generateApiToken("read");
  const scrobbleToken = generateApiToken("scrobble");
  const now = Date.now();
  app.scrobblDb.db
    .insert(schema.apiTokens)
    .values([
      {
        id: randomUUID(),
        label: "abhi.now",
        scope: "read",
        tokenHash: readToken.hash,
        tokenPrefix: readToken.prefix,
        createdAt: now,
      },
      {
        id: randomUUID(),
        label: "Pano",
        scope: "scrobble",
        tokenHash: scrobbleToken.hash,
        tokenPrefix: scrobbleToken.prefix,
        createdAt: now,
      },
    ])
    .run();

  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { password: TEST_PASSWORD },
  });
  const adminCookie = (login.headers["set-cookie"] as string).split(";")[0];

  // Seed one item + log via admin cookie
  const created = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie: adminCookie },
    payload: {
      item: { kind: "game", provider: "manual", title: "Minecraft" },
      durationMinutes: 90,
    },
  });
  assert.equal(created.statusCode, 201);
  const createdLog = created.json() as { id: string; itemId: string };

  const readEndpoints = [
    "/api/v1/now-playing",
    "/api/v1/overview",
    "/api/v1/diary",
    `/api/v1/items/${createdLog.itemId}`,
    "/api/v1/feed.json",
    "/api/v1/feed.xml",
  ];

  for (const url of readEndpoints) {
    // Unauthenticated -> 401
    assert.equal(
      (await app.inject(url)).statusCode,
      401,
      `Expected 401 unauthenticated for ${url}`,
    );
    // Scrobble token -> 403
    assert.equal(
      (
        await app.inject({
          url,
          headers: { authorization: `Bearer ${scrobbleToken.raw}` },
        })
      ).statusCode,
      403,
      `Expected 403 for scrobble token on ${url}`,
    );
    // Read token -> 200
    assert.equal(
      (
        await app.inject({
          url,
          headers: { authorization: `Bearer ${readToken.raw}` },
        })
      ).statusCode,
      200,
      `Expected 200 for read token on ${url}`,
    );
    // Admin cookie -> 200
    assert.equal(
      (await app.inject({ url, headers: { cookie: adminCookie } })).statusCode,
      200,
      `Expected 200 for admin cookie on ${url}`,
    );
  }

  // Read token and scrobble token cannot write or access admin-only endpoints
  const adminRequests = [
    { method: "GET" as const, url: "/api/search?kind=game&q=mine" },
    { method: "GET" as const, url: `/api/items/${createdLog.itemId}/suggest` },
    {
      method: "POST" as const,
      url: "/api/logs",
      payload: { itemId: createdLog.itemId, durationMinutes: 30 },
    },
    {
      method: "PATCH" as const,
      url: `/api/logs/${createdLog.id}`,
      payload: { durationMinutes: 120 },
    },
    { method: "DELETE" as const, url: `/api/logs/${createdLog.id}` },
    { method: "GET" as const, url: "/api/export" },
    { method: "GET" as const, url: "/api/settings" },
  ];

  for (const req of adminRequests) {
    assert.equal(
      (await app.inject(req)).statusCode,
      401,
      `Expected 401 unauthenticated for ${req.method} ${req.url}`,
    );
    assert.equal(
      (
        await app.inject({
          ...req,
          headers: { authorization: `Bearer ${readToken.raw}` },
        })
      ).statusCode,
      401,
      `Expected 401 for read token on ${req.method} ${req.url}`,
    );
    assert.equal(
      (
        await app.inject({
          ...req,
          headers: { authorization: `Bearer ${scrobbleToken.raw}` },
        })
      ).statusCode,
      401,
      `Expected 401 for scrobble token on ${req.method} ${req.url}`,
    );
  }
});
