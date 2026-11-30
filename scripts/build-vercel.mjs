import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const projectDirectory = fileURLToPath(new URL("../", import.meta.url));
const [command = "build", ...args] = process.argv.slice(2);

if (!["build", "start", "dev"].includes(command)) {
  console.error("Usage: node scripts/build-vercel.mjs [build|start|dev] [Next options]");
  process.exit(1);
}

const child = spawn(
  process.execPath,
  [require.resolve("next/dist/bin/next"), command, ...(command === "build" ? ["--webpack"] : []), ...args],
  {
    cwd: projectDirectory,
    env: { ...process.env, COURSEMENTOR_NATIVE_NEXT: "1" },
    stdio: "inherit",
  },
);

child.once("error", (error) => {
  console.error(`Unable to start native Next: ${error.message}`);
  process.exitCode = 1;
});
child.once("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
