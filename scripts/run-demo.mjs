import { spawn, spawnSync } from "node:child_process";
import { readFile, writeFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import path from "node:path";
import net from "node:net";

const root = fileURLToPath(new URL("../", import.meta.url));
const qa = process.argv.includes("--qa");
const modelFixture = qa && process.argv.includes("--model-fixture");
const appPort = qa ? 5174 : 5173;
const ragPort = qa ? 4319 : 4318;
const serviceAddress = `http://127.0.0.1:${ragPort}`;
let adminToken = "";
const children = [];
let stopping = false;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort(port) {
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", () => reject(new Error(`Port ${port} is already in use. Stop that local demo before starting another.`)));
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null || !child.pid) continue;
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else child.kill("SIGTERM");
  }
  process.exit(code);
}

function launch(relativeFile, args = []) {
  const child = spawn(process.execPath, [fileURLToPath(new URL(`../${relativeFile}`, import.meta.url)), ...args], {
    cwd: root, stdio: "inherit", windowsHide: true,
    env: {
      ...process.env, COURSEMENTOR_RAG_PORT: String(ragPort), COURSEMENTOR_ADMIN_TOKEN: adminToken,
      ...(qa ? { CLOUDFLARE_ENV: "qa", COURSEMENTOR_RAG_DATA_DIR: path.join(root, "outputs", `admin-qa-data-${process.pid}`) } : {}),
    },
  });
  children.push(child);
  child.on("error", () => { console.error("A demo process failed to launch."); stop(1); });
  child.on("exit", (code) => { if (!stopping) stop(code || 0); });
  return child;
}

process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
try {
  try { await access(new URL("../local-rag/node_modules/@huggingface/transformers/package.json", import.meta.url)); }
  catch { throw new Error("Install the local model service first: npm run demo:setup"); }
  await freePort(ragPort);
  await freePort(appPort);
  const varsPath = new URL(qa ? "../.dev.vars.qa" : "../.dev.vars", import.meta.url);
  let existing = await readFile(varsPath, "utf8").catch((error) => { if (error.code === "ENOENT") return ""; throw error; });
  const configured = existing.match(/^\s*COURSEMENTOR_LOCAL_RAG_URL\s*=\s*["']?([^\r\n"'# ]+)/m);
  if (configured && configured[1].replace(/\/$/, "") !== serviceAddress) {
    throw new Error(`Set COURSEMENTOR_LOCAL_RAG_URL=${serviceAddress} in the local variables file before running this demo.`);
  }
  if (!configured) existing += `${existing.endsWith("\n") || !existing ? "" : "\n"}COURSEMENTOR_LOCAL_RAG_URL=${serviceAddress}\n`;
  const tokenLine = existing.match(/^\s*COURSEMENTOR_ADMIN_TOKEN\s*=([^\r\n]*)/m);
  const configuredToken = tokenLine?.[1].trim().replace(/^(["'])(.*)\1$/, "$2") ?? "";
  if (configuredToken && (configuredToken.length < 24 || configuredToken.length > 512 || /\s/.test(configuredToken))) throw new Error("COURSEMENTOR_ADMIN_TOKEN must contain 24–512 random characters without whitespace.");
  adminToken = configuredToken || randomBytes(32).toString("base64url");
  if (!configuredToken) {
    if (tokenLine) existing = existing.replace(/^\s*COURSEMENTOR_ADMIN_TOKEN\s*=[^\r\n]*/m, `COURSEMENTOR_ADMIN_TOKEN=${adminToken}`);
    else existing += `${existing.endsWith("\n") ? "" : "\n"}COURSEMENTOR_ADMIN_TOKEN=${adminToken}\n`;
  }
  await writeFile(varsPath, existing, { mode: 0o600 });
  console.log(`Admin sign-in uses COURSEMENTOR_ADMIN_TOKEN from ${qa ? ".dev.vars.qa" : ".dev.vars"}. The key is not printed or sent to a model.`);
  console.log("Starting local embeddings and vector database. First run downloads the model; later runs use the cache.");
  launch(modelFixture ? "qa/model-service.mjs" : "local-rag/server.mjs");
  const deadline = Date.now() + 180_000;
  let ready = false;
  while (Date.now() < deadline && !stopping) {
    try {
      const result = await fetch(`${serviceAddress}/health`, { signal: AbortSignal.timeout(1500) });
      const health = await result.json();
      if (health.status === "error") throw new Error("The local index could not start. Run npm run rag:index for details.");
      if (health.status === "ready") { ready = true; break; }
    } catch (error) { if (error.message?.startsWith("The local index")) throw error; }
    await sleep(500);
  }
  if (!ready) throw new Error("Local model setup timed out. Run npm run rag:index to finish setup, then retry.");
  console.log(`Retrieval is ready. Admin: http://127.0.0.1:${appPort}/admin | Student: http://127.0.0.1:${appPort}/student`);
  console.log("Press Ctrl+C to stop both services.");
  // The QA preview has separate ports/data and bypasses Vinext's one-dev-server
  // checkout lock, so an already running user demo is left undisturbed.
  if (qa) launch("node_modules/vite/bin/vite.js", ["--port", String(appPort), "--strictPort"]);
  else launch("scripts/run-framework.mjs", ["dev", "--port", String(appPort)]);
} catch (error) { console.error(error.message); stop(1); }
