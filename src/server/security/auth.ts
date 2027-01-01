import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { ScrobblDatabase } from "../db/index.js";
import type { ApiTokenRow } from "../db/schema.js";
import type { TokenScope } from "../../shared/types.js";

export const SESSION_COOKIE_NAME = "scrobbl_session";
export const SESSION_TTL_SECONDS = 7 * 86_400;
export const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

export async function loadOrCreateSessionSecret(
  databasePath: string,
  envSecret?: string,
): Promise<string> {
  const trimmedEnv = envSecret?.trim();
  if (trimmedEnv) {
    if (trimmedEnv.length < 32) {
      throw new Error("SESSION_SECRET must contain at least 32 characters");
    }
    return trimmedEnv;
  }

  const dbDir = dirname(resolve(databasePath));
  await mkdir(dbDir, { recursive: true });
  const secretPath = resolve(dbDir, "session.key");

  try {
    const existing = (await readFile(secretPath, "utf8")).trim();
    if (existing.length < 32) {
      throw new Error(
        `Persisted session key at ${secretPath} is shorter than 32 characters`,
      );
    }
    return existing;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const generated = randomBytes(32).toString("hex");
  try {
    await writeFile(secretPath, `${generated}\n`, { mode: 0o600, flag: "wx" });
    return generated;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      return (await readFile(secretPath, "utf8")).trim();
    }
    throw error;
  }
}

export function verifyAdminPassword(
  candidate: string,
  expected: string,
): boolean {
  const digest = (value: string) =>
    createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(candidate), digest(expected));
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateApiToken(scope: TokenScope): {
  raw: string;
  hash: string;
  prefix: string;
} {
  const tag = scope === "read" ? "scr_r_" : "scr_s_";
  const raw = `${tag}${randomBytes(24).toString("base64url")}`;
  return {
    raw,
    hash: hashToken(raw),
    prefix: raw.slice(0, 8),
  };
}

export function extractAuthToken(
  authorizationHeader: string | undefined,
): { scheme: "bearer" | "token"; token: string } | null {
  if (!authorizationHeader) return null;
  const match = authorizationHeader.trim().match(/^(Bearer|Token)\s+(\S+)$/i);
  if (!match) return null;
  return {
    scheme: match[1].toLowerCase() === "bearer" ? "bearer" : "token",
    token: match[2],
  };
}

export function getClientIp(
  request: FastifyRequest,
  trustCloudflare: boolean,
): string {
  if (trustCloudflare) {
    const cfIp = request.headers["cf-connecting-ip"];
    if (typeof cfIp === "string" && cfIp.trim()) {
      return cfIp.trim();
    }
    const forwarded = request.headers["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.trim()) {
      const first = forwarded.split(",")[0]?.trim();
      if (first) return first;
    }
  }
  return request.ip;
}

export function isAdminSessionValid(
  request: FastifyRequest,
  now = Date.now(),
): boolean {
  const signedCookie = request.cookies[SESSION_COOKIE_NAME];
  if (!signedCookie) return false;
  const unsigned = request.unsignCookie(signedCookie);
  if (!unsigned.valid || !unsigned.value) return false;
  const expiresAt = Number(unsigned.value);
  return Number.isFinite(expiresAt) && expiresAt > now;
}

export function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, "");
}

export function isAllowedOrigin(
  request: FastifyRequest,
  publicOrigin?: string,
): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const originHeader = request.headers.origin;
  if (!originHeader) return true;
  const expected = normalizeOrigin(
    publicOrigin || `${request.protocol}://${request.host}`,
  );
  return normalizeOrigin(originHeader) === expected;
}

export function setSessionCookie(
  reply: FastifyReply,
  publicOrigin?: string,
  now = Date.now(),
): void {
  const secure = publicOrigin?.startsWith("https://") ?? false;
  reply.setCookie(SESSION_COOKIE_NAME, String(now + SESSION_TTL_MS), {
    path: "/",
    signed: true,
    httpOnly: true,
    sameSite: "strict",
    secure,
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(
  reply: FastifyReply,
  publicOrigin?: string,
): void {
  const secure = publicOrigin?.startsWith("https://") ?? false;
  reply.clearCookie(SESSION_COOKIE_NAME, {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure,
  });
}

export type AuthContext =
  | { kind: "admin" }
  | { kind: "token"; token: ApiTokenRow };

declare module "fastify" {
  interface FastifyRequest {
    authContext?: AuthContext;
  }
}

export type AuthGuards = {
  requireAdmin: (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => Promise<void>;
  requireRead: (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => Promise<void>;
  requireScrobble: (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => Promise<void>;
  authenticateToken: (
    request: FastifyRequest,
    allowedScopes: readonly TokenScope[],
  ) => { ok: true; token: ApiTokenRow } | { ok: false; status: 401 | 403; error: string };
};

export function createAuthGuards(
  db: ScrobblDatabase,
  options: { publicOrigin?: string },
): AuthGuards {
  const authenticateToken = (
    request: FastifyRequest,
    allowedScopes: readonly TokenScope[],
  ): { ok: true; token: ApiTokenRow } | { ok: false; status: 401 | 403; error: string } => {
    const parsed = extractAuthToken(request.headers.authorization);
    if (!parsed) {
      return { ok: false, status: 401, error: "Authentication required" };
    }
    const token = db.findActiveTokenByHash(hashToken(parsed.token));
    if (!token) {
      return { ok: false, status: 401, error: "Invalid or revoked token" };
    }
    if (!allowedScopes.includes(token.scope)) {
      return { ok: false, status: 403, error: "Insufficient token scope" };
    }
    db.touchTokenLastUsed(token.id);
    return { ok: true, token };
  };

  const requireAdmin = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    if (!isAdminSessionValid(request)) {
      return reply.code(401).send({ error: "Sign in to continue" });
    }
    if (!isAllowedOrigin(request, options.publicOrigin)) {
      return reply.code(403).send({ error: "Origin not allowed" });
    }
    request.authContext = { kind: "admin" };
  };

  const requireRead = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    if (isAdminSessionValid(request)) {
      if (!isAllowedOrigin(request, options.publicOrigin)) {
        return reply.code(403).send({ error: "Origin not allowed" });
      }
      request.authContext = { kind: "admin" };
      return;
    }
    const result = authenticateToken(request, ["read"]);
    if (!result.ok) {
      return reply.code(result.status).send({ error: result.error });
    }
    request.authContext = { kind: "token", token: result.token };
  };

  const requireScrobble = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    const result = authenticateToken(request, ["scrobble"]);
    if (!result.ok) {
      return reply.code(result.status).send({ error: result.error });
    }
    request.authContext = { kind: "token", token: result.token };
  };

  return {
    requireAdmin,
    requireRead,
    requireScrobble,
    authenticateToken,
  };
}
