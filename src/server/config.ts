import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { isValidTimezone } from "./dates.js";

export type TrustProxyConfig = boolean | string | string[];

export type ServerConfig = {
  host: string;
  port: number;
  databasePath: string;
  adminPassword: string;
  sessionSecret?: string;
  publicOrigin?: string;
  trustProxy: TrustProxyConfig;
  timezone: string;
  providers: {
    tmdbApiToken?: string;
    twitchClientId?: string;
    twitchClientSecret?: string;
    apiContact?: string;
  };
  gameSync: {
    steamApiKey?: string;
    steamId?: string;
    intervalMinutes: number;
  };
  warnings: string[];
};

const SECRET_ENV_KEYS = [
  "ADMIN_PASSWORD",
  "SESSION_SECRET",
  "TMDB_API_TOKEN",
  "TWITCH_CLIENT_SECRET",
  "STEAM_API_KEY",
] as const;

function readSecretFromEnv(
  env: NodeJS.ProcessEnv,
  key: string,
): string | undefined {
  const direct = env[key];
  if (direct !== undefined && direct.trim() !== "") {
    return direct;
  }
  const filePath = env[`${key}_FILE`]?.trim();
  if (!filePath) return direct;

  try {
    const content = readFileSync(filePath, "utf8").trim();
    if (!content) {
      throw new Error(`${key}_FILE (${filePath}) is empty`);
    }
    return content;
  } catch (error) {
    if (error instanceof Error && error.message.includes(`${key}_FILE`)) {
      throw error;
    }
    throw new Error(
      `Failed to read ${key}_FILE (${filePath}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function parseTrustProxy(raw: string | undefined): TrustProxyConfig {
  const trimmed = raw?.trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (lower === "false" || lower === "0" || lower === "no" || lower === "off") {
    return false;
  }
  if (lower === "true" || lower === "yes" || lower === "on") {
    return true;
  }
  if (/^\d+$/.test(trimmed)) {
    throw new Error(
      "TRUST_PROXY does not accept numeric hop counts in Fastify 5; use false, true, or a preset/IP/CIDR (e.g. loopback, 172.16.0.0/12)",
    );
  }

  const entries = trimmed
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (entries.length === 0) return false;
  return entries.length === 1 ? entries[0] : entries;
}

const optionalNonEmpty = z
  .string()
  .optional()
  .transform((val) => {
    const trimmed = val?.trim();
    return trimmed ? trimmed : undefined;
  });

const envSchema = z.object({
  HOST: z
    .string()
    .optional()
    .transform((v) => v?.trim() || "0.0.0.0"),
  PORT: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? "3000" : v.trim()))
    .refine((v) => /^\d+$/.test(v), "PORT must be an integer between 1 and 65535")
    .transform((v) => Number.parseInt(v, 10))
    .refine(
      (n) => n >= 1 && n <= 65535,
      "PORT must be an integer between 1 and 65535",
    ),
  DATABASE_PATH: z
    .string()
    .optional()
    .transform((v) => resolve(v?.trim() || "data/scrobbl.db")),
  ADMIN_PASSWORD: z
    .string({ error: "ADMIN_PASSWORD is required" })
    .min(12, "ADMIN_PASSWORD must contain at least 12 characters"),
  SESSION_SECRET: optionalNonEmpty.refine(
    (v) => v === undefined || v.length >= 32,
    "SESSION_SECRET must contain at least 32 characters",
  ),
  PUBLIC_ORIGIN: optionalNonEmpty.transform((val, ctx) => {
    if (!val) return undefined;
    try {
      const parsed = new URL(val);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        ctx.addIssue({
          code: "custom",
          message: "PUBLIC_ORIGIN must start with http:// or https://",
        });
        return z.NEVER;
      }
      return parsed.origin;
    } catch {
      ctx.addIssue({
        code: "custom",
        message: "PUBLIC_ORIGIN must be a valid URL (e.g. https://scrobbl.example.com)",
      });
      return z.NEVER;
    }
  }),
  TZ: z
    .string()
    .optional()
    .transform((v) => v?.trim() || "Asia/Kolkata")
    .refine(isValidTimezone, "TZ must be a valid IANA timezone (e.g. UTC, America/New_York)"),
  TRUST_PROXY: z.string().optional(),
  TRUST_CLOUDFLARE_HEADERS: z.string().optional(),
  GAME_SYNC_INTERVAL_MIN: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? "15" : v.trim()))
    .refine(
      (v) => /^\d+$/.test(v),
      "GAME_SYNC_INTERVAL_MIN must be an integer between 1 and 1440",
    )
    .transform((v) => Number.parseInt(v, 10))
    .refine(
      (n) => n >= 1 && n <= 1440,
      "GAME_SYNC_INTERVAL_MIN must be an integer between 1 and 1440",
    ),
  TMDB_API_TOKEN: optionalNonEmpty,
  TWITCH_CLIENT_ID: optionalNonEmpty,
  TWITCH_CLIENT_SECRET: optionalNonEmpty,
  API_CONTACT: optionalNonEmpty,
  STEAM_API_KEY: optionalNonEmpty,
  STEAM_ID: optionalNonEmpty,
});

export function loadServerConfig(
  env: NodeJS.ProcessEnv = process.env,
): ServerConfig {
  const hydrated: Record<string, string | undefined> = { ...env };
  for (const key of SECRET_ENV_KEYS) {
    hydrated[key] = readSecretFromEnv(env, key);
  }

  const parsed = envSchema.safeParse(hydrated);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => {
        const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
        return `  - ${path}${issue.message}`;
      })
      .join("\n");
    throw new Error(`Invalid server configuration:\n${details}`);
  }

  const data = parsed.data;
  const warnings: string[] = [];

  let trustProxy: TrustProxyConfig;
  if (data.TRUST_PROXY !== undefined && data.TRUST_PROXY.trim() !== "") {
    trustProxy = parseTrustProxy(data.TRUST_PROXY);
  } else if (data.TRUST_CLOUDFLARE_HEADERS?.trim().toLowerCase() === "true") {
    trustProxy = true;
    warnings.push(
      "TRUST_CLOUDFLARE_HEADERS is deprecated; set TRUST_PROXY instead (e.g. TRUST_PROXY=loopback,uniquelocal or TRUST_PROXY=true)",
    );
  } else {
    trustProxy = false;
  }

  if (Boolean(data.TWITCH_CLIENT_ID) !== Boolean(data.TWITCH_CLIENT_SECRET)) {
    warnings.push(
      "IGDB requires both TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET; only one is currently set",
    );
  }
  if (Boolean(data.STEAM_API_KEY) !== Boolean(data.STEAM_ID)) {
    warnings.push(
      "Steam sync requires both STEAM_API_KEY and STEAM_ID; only one is currently set",
    );
  }

  return {
    host: data.HOST,
    port: data.PORT,
    databasePath: data.DATABASE_PATH,
    adminPassword: data.ADMIN_PASSWORD,
    sessionSecret: data.SESSION_SECRET,
    publicOrigin: data.PUBLIC_ORIGIN,
    trustProxy,
    timezone: data.TZ,
    providers: {
      tmdbApiToken: data.TMDB_API_TOKEN,
      twitchClientId: data.TWITCH_CLIENT_ID,
      twitchClientSecret: data.TWITCH_CLIENT_SECRET,
      apiContact: data.API_CONTACT,
    },
    gameSync: {
      steamApiKey: data.STEAM_API_KEY,
      steamId: data.STEAM_ID,
      intervalMinutes: data.GAME_SYNC_INTERVAL_MIN,
    },
    warnings,
  };
}
