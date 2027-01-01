import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

let cachedRoot: string | null = null;

/**
 * Resolves the package root relative to this module's location so bundled
 * (`dist/server/index.js`) and unbundled (`src/server/...`) executions find
 * `drizzle/` and `dist/public/` regardless of `process.cwd()`.
 */
export function resolvePackageRoot(): string {
  if (cachedRoot) return cachedRoot;

  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) {
      cachedRoot = dir;
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  cachedRoot = resolve(".");
  return cachedRoot;
}

export function defaultMigrationsFolder(): string {
  return join(resolvePackageRoot(), "drizzle");
}

export function defaultStaticRoot(): string {
  return join(resolvePackageRoot(), "dist", "public");
}
