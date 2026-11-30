import { AsyncLocalStorage } from "node:async_hooks";

export interface ServerRuntime {
  OPENROUTER_API_KEY?: string;
  COURSEMENTOR_MODEL?: string;
  COURSEMENTOR_ALLOW_EXTERNAL?: string;
  COURSEMENTOR_LOCAL_RAG_URL?: string;
  COURSEMENTOR_ADMIN_TOKEN?: string;
  COURSEMENTOR_BACKEND?: string;
  BLOB_READ_WRITE_TOKEN?: string;
  COURSEMENTOR_BLOB_PATH?: string;
}

const runtime = new AsyncLocalStorage<ServerRuntime>();

/** Keep Worker secrets scoped to their request, never in a global mutable object. */
export function runWithServerRuntime<T>(env: ServerRuntime, run: () => T): T {
  return runtime.run(env, run);
}

export function getServerRuntime(): ServerRuntime {
  const current = runtime.getStore();
  if (current) return current;
  // This fallback supports Node tooling and direct route tests. Worker requests
  // receive their actual bindings through runWithServerRuntime in worker/index.ts.
  return {
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    COURSEMENTOR_MODEL: process.env.COURSEMENTOR_MODEL,
    COURSEMENTOR_ALLOW_EXTERNAL: process.env.COURSEMENTOR_ALLOW_EXTERNAL,
    COURSEMENTOR_LOCAL_RAG_URL: process.env.COURSEMENTOR_LOCAL_RAG_URL,
    COURSEMENTOR_ADMIN_TOKEN: process.env.COURSEMENTOR_ADMIN_TOKEN,
    COURSEMENTOR_BACKEND: process.env.COURSEMENTOR_BACKEND,
    BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN,
    COURSEMENTOR_BLOB_PATH: process.env.COURSEMENTOR_BLOB_PATH,
  };
}

export function providerIsEnabled(env: ServerRuntime): boolean {
  return env.COURSEMENTOR_ALLOW_EXTERNAL === "true"
    && Boolean(env.OPENROUTER_API_KEY?.trim())
    && Boolean(env.COURSEMENTOR_MODEL?.trim());
}
