import "dotenv/config";
import { dirname, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { buildApp } from "./app.js";
import { loadOrCreateSessionSecret } from "./security/auth.js";

const databasePath = resolve(process.env.DATABASE_PATH || "data/scrobbl.db");
await mkdir(dirname(databasePath), { recursive: true });

const sessionSecret = await loadOrCreateSessionSecret(
  databasePath,
  process.env.SESSION_SECRET,
);

const app = await buildApp({
  databasePath,
  adminPassword: process.env.ADMIN_PASSWORD || "",
  sessionSecret,
  publicOrigin: process.env.PUBLIC_ORIGIN || undefined,
  trustCloudflare: process.env.TRUST_CLOUDFLARE_HEADERS === "true",
  timezone: process.env.TZ || "Asia/Kolkata",
  providers: {
    tmdbApiToken: process.env.TMDB_API_TOKEN || undefined,
    twitchClientId: process.env.TWITCH_CLIENT_ID || undefined,
    twitchClientSecret: process.env.TWITCH_CLIENT_SECRET || undefined,
    apiContact: process.env.API_CONTACT || undefined,
  },
  gameSync: {
    steamApiKey: process.env.STEAM_API_KEY || undefined,
    steamId: process.env.STEAM_ID || undefined,
    intervalMinutes: Number(process.env.GAME_SYNC_INTERVAL_MIN || 15),
    enableScheduler: true,
  },
  logger: true,
});

let closing = false;
const close = async () => {
  if (closing) return;
  closing = true;
  await app.close();
  process.exit(0);
};

process.on("SIGTERM", close);
process.on("SIGINT", close);

await app.listen({
  host: process.env.HOST || "0.0.0.0",
  port: Number(process.env.PORT || 3000),
});
