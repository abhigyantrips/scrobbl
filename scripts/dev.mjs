import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";

await mkdir("dist/public", { recursive: true });

const children = [
  spawn("node", ["--import=tsx", "--watch", "src/server/index.ts"], {
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "development" },
  }),
  spawn("node_modules/.bin/vite", [], { stdio: "inherit" }),
];

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

for (const child of children) {
  child.on("exit", (code) => {
    stop();
    process.exit(code ?? 0);
  });
}
