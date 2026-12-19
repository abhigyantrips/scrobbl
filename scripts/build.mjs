import { build } from "esbuild";
import { build as viteBuild } from "vite";

await viteBuild();
await build({
  entryPoints: ["src/server/index.ts"],
  outdir: "dist/server",
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  sourcemap: true,
  target: "node22",
});
