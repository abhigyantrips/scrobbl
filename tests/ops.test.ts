import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/server/app.js";
import { loadServerConfig, parseTrustProxy } from "../src/server/config.js";
import { HttpError } from "../src/server/log-metrics.js";
import {
  defaultMigrationsFolder,
  defaultStaticRoot,
} from "../src/server/paths.js";
import { createGameSyncService } from "../src/server/sync/scheduler.js";
import { ScrobblDatabase } from "../src/server/db/index.js";
import { createIgdbProvider } from "../src/server/providers/igdb.js";
// @ts-expect-error ESM mjs script without .d.ts
import { runBackup } from "../scripts/backup.mjs";
// @ts-expect-error ESM mjs script without .d.ts
import { runRestore } from "../scripts/restore.mjs";

const TEST_PASSWORD = "test-admin-password-123";
const TEST_SECRET = "0123456789abcdef0123456789abcdef";

function makeTempDir(prefix = "scrobbl-ops-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

test("loadServerConfig validates env vars, supports *_FILE secrets, and parses TRUST_PROXY", () => {
  const dir = makeTempDir();
  try {
    const pwFile = join(dir, "admin_password");
    writeFileSync(pwFile, `${TEST_PASSWORD}\n`, "utf8");

    const cfg = loadServerConfig({
      ADMIN_PASSWORD_FILE: pwFile,
      PORT: "8080",
      GAME_SYNC_INTERVAL_MIN: "30",
      PUBLIC_ORIGIN: "https://media.example.com/",
      TRUST_PROXY: "loopback",
      TZ: "UTC",
      STEAM_API_KEY: "steam-only-key",
    });

    assert.equal(cfg.adminPassword, TEST_PASSWORD);
    assert.equal(cfg.port, 8080);
    assert.equal(cfg.gameSync.intervalMinutes, 30);
    assert.equal(cfg.publicOrigin, "https://media.example.com");
    assert.equal(cfg.trustProxy, "loopback");
    assert.equal(cfg.timezone, "UTC");
    assert.ok(cfg.warnings.some((w) => w.includes("STEAM_API_KEY")));

    // Deprecated TRUST_CLOUDFLARE_HEADERS still works with warning
    const legacyCfg = loadServerConfig({
      ADMIN_PASSWORD: TEST_PASSWORD,
      TRUST_CLOUDFLARE_HEADERS: "true",
    });
    assert.equal(legacyCfg.trustProxy, true);
    assert.ok(
      legacyCfg.warnings.some((w) => w.includes("TRUST_CLOUDFLARE_HEADERS")),
    );

    // Invalid GAME_SYNC_INTERVAL_MIN rejects (prevents NaN 1ms setInterval)
    assert.throws(
      () =>
        loadServerConfig({
          ADMIN_PASSWORD: TEST_PASSWORD,
          GAME_SYNC_INTERVAL_MIN: "abc",
        }),
      /GAME_SYNC_INTERVAL_MIN/,
    );
    assert.throws(
      () =>
        loadServerConfig({
          ADMIN_PASSWORD: TEST_PASSWORD,
          GAME_SYNC_INTERVAL_MIN: "0",
        }),
      /GAME_SYNC_INTERVAL_MIN/,
    );

    // Invalid PORT, PUBLIC_ORIGIN, TZ reject cleanly
    assert.throws(
      () => loadServerConfig({ ADMIN_PASSWORD: TEST_PASSWORD, PORT: "99999" }),
      /PORT/,
    );
    assert.throws(
      () =>
        loadServerConfig({
          ADMIN_PASSWORD: TEST_PASSWORD,
          PUBLIC_ORIGIN: "not-a-url",
        }),
      /PUBLIC_ORIGIN/,
    );
    assert.throws(
      () =>
        loadServerConfig({
          ADMIN_PASSWORD: TEST_PASSWORD,
          TZ: "Mars/Olympus",
        }),
      /TZ/,
    );

    assert.equal(parseTrustProxy("false"), false);
    assert.equal(parseTrustProxy("true"), true);
    assert.throws(() => parseTrustProxy("2"), /numeric hop counts/);
    assert.equal(parseTrustProxy("loopback"), "loopback");
    assert.deepEqual(parseTrustProxy("127.0.0.1, 10.0.0.0/8"), [
      "127.0.0.1",
      "10.0.0.0/8",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("error handler returns 500 for unexpected errors and preserves 5xx HttpError status", async (t) => {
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

  app.get("/api/_test/crash", async () => {
    throw new Error("boom");
  });
  app.get("/api/_test/bad-gateway", async () => {
    throw new HttpError(502, "Upstream provider failed");
  });

  const crashRes = await app.inject({ url: "/api/_test/crash" });
  assert.equal(crashRes.statusCode, 500);
  assert.deepEqual(crashRes.json(), { error: "Internal server error" });

  const gwRes = await app.inject({ url: "/api/_test/bad-gateway" });
  assert.equal(gwRes.statusCode, 502);
  assert.deepEqual(gwRes.json(), { error: "Upstream provider failed" });
});

test("game sync scheduler guards against NaN interval and logs failures to injected logger", async (t) => {
  const dir = makeTempDir();
  const db = new ScrobblDatabase(join(dir, "test.db"));
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const warnMessages: string[] = [];
  const logger = {
    debug: () => {},
    info: () => {},
    warn: (_obj: unknown, msg?: string) => {
      if (msg) warnMessages.push(msg);
    },
    error: () => {},
  };

  const service = createGameSyncService({
    db,
    igdb: createIgdbProvider({}),
    sessionSecret: TEST_SECRET,
    defaultTimezone: "UTC",
    logger,
    config: {
      steamApiKey: "key",
      steamId: "76561198000000000",
      intervalMinutes: Number.NaN,
      fetchImpl: async () => {
        throw new Error("network down");
      },
    },
  });

  assert.equal(service.intervalMinutes, 15);
  await service.pollSteamLive();
  assert.ok(
    warnMessages.some((m) => m.includes("Steam live status poll failed")),
  );
});

test("backup and restore include SQLite DB, posters/, session.key (0600), and manifest", async () => {
  const dir = makeTempDir();
  try {
    const sourceDataDir = join(dir, "source-data");
    const sourceDbPath = join(sourceDataDir, "scrobbl.db");
    const db = new ScrobblDatabase(sourceDbPath);
    db.updateProfileSettings({ displayName: "Backup Tester" });
    db.close();

    const postersDir = join(sourceDataDir, "posters");
    mkdirSync(postersDir, { recursive: true });
    writeFileSync(join(postersDir, "sample.png"), Buffer.from([1, 2, 3, 4]));
    writeFileSync(join(sourceDataDir, "session.key"), `${TEST_SECRET}\n`, {
      mode: 0o600,
    });

    const backupDir = join(dir, "backup-out");
    const { manifest } = await runBackup({
      databasePath: sourceDbPath,
      targetDir: backupDir,
    });

    assert.equal(manifest.version, 1);
    assert.equal(manifest.databaseFile, "scrobbl.db");
    assert.equal(manifest.includesPosters, true);
    assert.equal(manifest.posterCount, 1);
    assert.equal(manifest.includesSessionKey, true);
    assert.ok(existsSync(join(backupDir, "scrobbl.db")));
    assert.ok(existsSync(join(backupDir, "posters", "sample.png")));
    assert.equal(statSync(join(backupDir, "session.key")).mode & 0o777, 0o600);

    // Refuses to overwrite non-empty backup target without --force
    await assert.rejects(
      () => runBackup({ databasePath: sourceDbPath, targetDir: backupDir }),
      /--force/,
    );

    // Restore into fresh data dir (with pre-existing stale DB/WAL requiring --force)
    const destDataDir = join(dir, "dest-data");
    mkdirSync(destDataDir, { recursive: true });
    const destDbPath = join(destDataDir, "scrobbl.db");
    writeFileSync(destDbPath, "stale");
    writeFileSync(`${destDbPath}-wal`, "stale-wal");

    await assert.rejects(
      () => runRestore({ backupPath: backupDir, databasePath: destDbPath }),
      /--force/,
    );

    const restored = await runRestore({
      backupPath: backupDir,
      databasePath: destDbPath,
      force: true,
    });
    assert.equal(restored.restoredPosters, true);
    assert.equal(restored.restoredSessionKey, true);
    assert.equal(existsSync(`${destDbPath}-wal`), false);
    assert.deepEqual(
      readFileSync(join(destDataDir, "posters", "sample.png")),
      Buffer.from([1, 2, 3, 4]),
    );
    assert.equal(
      statSync(join(destDataDir, "session.key")).mode & 0o777,
      0o600,
    );

    const restoredDb = new ScrobblDatabase(destDbPath);
    assert.equal(restoredDb.getProfileSettings().displayName, "Backup Tester");
    restoredDb.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("defaultMigrationsFolder and defaultStaticRoot resolve relative to module path, not process.cwd()", () => {
  const originalCwd = process.cwd();
  const dir = makeTempDir();
  try {
    process.chdir(dir);
    const migrationsDir = defaultMigrationsFolder();
    const staticDir = defaultStaticRoot();
    assert.ok(existsSync(join(migrationsDir, "meta", "_journal.json")));
    assert.ok(staticDir.endsWith(join("dist", "public")));

    const db = new ScrobblDatabase(join(dir, "cwd-independent.db"));
    assert.equal(db.ping(), true);
    db.close();
  } finally {
    process.chdir(originalCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});
