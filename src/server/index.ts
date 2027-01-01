import "dotenv/config";
import { dirname } from "node:path";
import { mkdir } from "node:fs/promises";
import { buildApp } from "./app.js";
import { loadServerConfig } from "./config.js";
import { loadOrCreateSessionSecret } from "./security/auth.js";

let config;
try {
  config = loadServerConfig();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

await mkdir(dirname(config.databasePath), { recursive: true });

const sessionSecret = await loadOrCreateSessionSecret(
  config.databasePath,
  config.sessionSecret,
);

const app = await buildApp({
  databasePath: config.databasePath,
  adminPassword: config.adminPassword,
  sessionSecret,
  publicOrigin: config.publicOrigin,
  trustProxy: config.trustProxy,
  timezone: config.timezone,
  providers: config.providers,
  gameSync: {
    ...config.gameSync,
    enableScheduler: true,
  },
  logger: true,
});

for (const warning of config.warnings) {
  app.log.warn(warning);
}

let closing = false;
const close = async (signal: string) => {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, "Shutting down");
  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, "Error during shutdown");
    process.exit(1);
  }
};

process.on("SIGTERM", () => void close("SIGTERM"));
process.on("SIGINT", () => void close("SIGINT"));

try {
  await app.listen({
    host: config.host,
    port: config.port,
  });
} catch (error) {
  app.log.error({ err: error }, "Failed to start server");
  await app.close().catch(() => {});
  process.exit(1);
}
