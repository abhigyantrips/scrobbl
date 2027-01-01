import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function verifySqliteFile(dbPath) {
  const db = new Database(dbPath, { readonly: true });
  try {
    const row = db.pragma("quick_check", { simple: true });
    if (row !== "ok") {
      throw new Error(`SQLite integrity check failed: ${String(row)}`);
    }
  } finally {
    db.close();
  }
}

export async function runRestore(options) {
  const backupSource = resolve(options.backupPath);
  if (!existsSync(backupSource)) {
    throw new Error(`Backup path not found: ${backupSource}`);
  }

  const destDb = resolve(
    options.databasePath || process.env.DATABASE_PATH || "data/scrobbl.db",
  );
  const destDataDir = dirname(destDb);

  const info = await stat(backupSource);
  let sourceDbPath;
  let sourcePostersDir = null;
  let sourceSessionKey = null;

  if (info.isDirectory()) {
    const manifestPath = join(backupSource, "manifest.json");
    let dbFilename = "scrobbl.db";
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      if (typeof manifest.databaseFile === "string" && manifest.databaseFile) {
        dbFilename = manifest.databaseFile;
      }
    }
    sourceDbPath = join(backupSource, dbFilename);
    if (!existsSync(sourceDbPath)) {
      throw new Error(`Database file missing from backup: ${sourceDbPath}`);
    }
    const candidatePosters = join(backupSource, "posters");
    if (existsSync(candidatePosters)) {
      sourcePostersDir = candidatePosters;
    }
    const candidateKey = join(backupSource, "session.key");
    if (existsSync(candidateKey)) {
      sourceSessionKey = candidateKey;
    }
  } else {
    sourceDbPath = backupSource;
  }

  if (resolve(sourceDbPath) === destDb) {
    throw new Error("Restore source and destination database must differ");
  }

  verifySqliteFile(sourceDbPath);

  if (existsSync(destDb) && !options.force) {
    throw new Error(
      `Destination database already exists at ${destDb}. Stop scrobbl first and pass --force to overwrite.`,
    );
  }

  await mkdir(destDataDir, { recursive: true });

  // Remove stale WAL/SHM sidecars so SQLite never replays old frames onto the restored DB.
  for (const suffix of ["-wal", "-shm"]) {
    await rm(`${destDb}${suffix}`, { force: true });
  }
  await copyFile(sourceDbPath, destDb);

  let restoredPosters = false;
  if (sourcePostersDir) {
    const destPostersDir = join(destDataDir, "posters");
    await rm(destPostersDir, { recursive: true, force: true });
    await cp(sourcePostersDir, destPostersDir, { recursive: true });
    restoredPosters = true;
  }

  let restoredSessionKey = false;
  if (sourceSessionKey) {
    const destSessionKey = join(destDataDir, "session.key");
    await copyFile(sourceSessionKey, destSessionKey);
    await chmod(destSessionKey, 0o600);
    restoredSessionKey = true;
  }

  return { destDb, restoredPosters, restoredSessionKey };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const positional = args.filter((a) => !a.startsWith("--"));

  if (!positional[0]) {
    console.error(
      "Usage: node scripts/restore.mjs <backup-dir-or-db-file> [--force]",
    );
    process.exit(1);
  }

  try {
    const result = await runRestore({
      backupPath: positional[0],
      force,
    });
    console.log(`Restored database to ${result.destDb}`);
    console.log(
      `  - posters: ${result.restoredPosters ? "restored" : "unchanged (not in backup)"}`,
    );
    console.log(
      `  - session.key: ${result.restoredSessionKey ? "restored (0600)" : "unchanged (not in backup)"}`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
