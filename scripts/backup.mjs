import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function runBackup(options = {}) {
  const sourceDb = resolve(
    options.databasePath || process.env.DATABASE_PATH || "data/scrobbl.db",
  );
  if (!existsSync(sourceDb)) {
    throw new Error(`Source database not found at ${sourceDb}`);
  }

  const dataDir = dirname(sourceDb);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const targetDir = resolve(
    options.targetDir || join(dataDir, "backups", `scrobbl-backup-${dateStamp}`),
  );

  if (targetDir === dataDir) {
    throw new Error("Backup destination must differ from data directory");
  }

  if (existsSync(targetDir)) {
    const existing = await readdir(targetDir);
    if (existing.length > 0 && !options.force) {
      throw new Error(
        `Backup destination already exists and is not empty: ${targetDir} (pass --force to overwrite)`,
      );
    }
    if (options.force) {
      await rm(targetDir, { recursive: true, force: true });
    }
  }

  await mkdir(targetDir, { recursive: true, mode: 0o700 });

  const dbFilename = basename(sourceDb);
  const destDb = join(targetDir, dbFilename);

  const db = new Database(sourceDb, { readonly: true });
  try {
    await db.backup(destDb);
  } finally {
    db.close();
  }

  const sourcePostersDir = join(dataDir, "posters");
  let includesPosters = false;
  let posterCount = 0;
  if (existsSync(sourcePostersDir)) {
    const entries = await readdir(sourcePostersDir);
    if (entries.length > 0) {
      const destPostersDir = join(targetDir, "posters");
      await cp(sourcePostersDir, destPostersDir, { recursive: true });
      includesPosters = true;
      posterCount = entries.length;
    }
  }

  const sourceSessionKey = join(dataDir, "session.key");
  let includesSessionKey = false;
  if (existsSync(sourceSessionKey)) {
    const destSessionKey = join(targetDir, "session.key");
    await copyFile(sourceSessionKey, destSessionKey);
    await chmod(destSessionKey, 0o600);
    includesSessionKey = true;
  }

  const manifest = {
    version: 1,
    createdAt: new Date().toISOString(),
    databaseFile: dbFilename,
    includesPosters,
    posterCount,
    includesSessionKey,
  };
  await writeFile(
    join(targetDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );

  return { targetDir, manifest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const positional = args.filter((a) => !a.startsWith("--"));

  try {
    const { targetDir, manifest } = await runBackup({
      targetDir: positional[0],
      force,
    });
    console.log(`Backup saved to ${targetDir}`);
    console.log(`  - database: ${manifest.databaseFile}`);
    console.log(
      `  - posters: ${manifest.includesPosters ? `${manifest.posterCount} file(s)` : "none"}`,
    );
    console.log(
      `  - session.key: ${manifest.includesSessionKey ? "included (0600)" : "not present (using env SESSION_SECRET)"}`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
