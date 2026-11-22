import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { openStore } from './store.mjs';
import { openKnowledgeStore } from './knowledge-store.mjs';
import { adminConfigured, authorizedAdmin } from './admin-auth.mjs';
import { MODEL, DIMENSIONS } from './embeddings.mjs';
import { isLocalRequest, parseSearch, readJson } from './http-validation.mjs';
import { openModelStore, validateInternalCompletion } from './model-store.mjs';
import { generateKnowledge } from './knowledge-generation.mjs';

function send(response, code, value) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(value));
}

/** Export the real request handler for tests without starting another process. */
export function createRagServer({ runtime, adminToken = process.env.COURSEMENTOR_ADMIN_TOKEN } = {}) {
  let activeRequests = 0;
  const server = http.createServer(async (request, response) => {
    if (!isLocalRequest(request.headers)) return send(response, 403, { error: 'Local requests only.' });
    const route = request.url?.split('?')[0];
    const { store, knowledge, models, status, progress } = runtime;
    if (request.method === 'GET' && route === '/health') return send(response, 200, {
      status, progress, model: MODEL, dimensions: DIMENSIONS,
      chunkCount: store?.manifest.chunkCount ?? 0, corpusId: store?.manifest.corpusId ?? 'cs221-mountaincar-v1',
      ...(store?.manifest ?? {}), adminConfigured: adminConfigured(adminToken),
      ...(knowledge ? { published: knowledge.health() } : {}),
    });
    if (route?.startsWith('/admin/') || route?.startsWith('/internal/')) {
      if (!adminConfigured(adminToken)) return send(response, 503, { error: 'Administrator access is not configured. Restart using npm run demo after configuring an admin access key.' });
      if (!authorizedAdmin(request.headers, adminToken)) return send(response, 401, { error: 'Administrator authentication is required.' });
    }
    if (!store || !knowledge || status !== 'ready') return send(response, 503, { error: 'Local knowledge and retrieval are not ready.', status });
    if (request.method === 'GET') {
      if (route === '/corpus') return send(response, 200, { ...store.corpus, ...store.manifest });
      if (route === '/published/corpus') return send(response, 200, knowledge.corpus());
      if (route === '/published/policy') return send(response, 200, { policy: knowledge.policy() });
      if (route === '/admin/sources') return send(response, 200, knowledge.state());
      if (route === '/published/model-status') return send(response, 200, { configured: models?.status().configured ?? false });
      if (route === '/admin/model') return models
        ? send(response, 200, { model: models.status() }) : send(response, 503, { error: 'Model settings are not ready.' });
    }
    if (request.method !== 'POST' || !['/search', '/admin/preview', '/admin/sources', '/admin/policy', '/admin/model', '/admin/generate', '/internal/complete'].includes(route)) return send(response, 404, { error: 'Not found.' });
    if (activeRequests >= 3) return send(response, 429, { error: 'Local retrieval is busy. Try again shortly.' });
    activeRequests++;
    try {
      const input = await readJson(request, route === '/admin/preview' ? 650_000 : route === '/internal/complete' ? 400_000 : 24_000);
      if (['/admin/model', '/admin/generate', '/internal/complete'].includes(route) && !models) return send(response, 503, { error: 'Model settings are not ready.' });
      if (route === '/admin/preview') return send(response, 201, await knowledge.preview(input));
      if (route === '/admin/sources') return send(response, 200, await knowledge.changeSource(input));
      if (route === '/admin/policy') return send(response, 200, await knowledge.setPolicy(input));
      if (route === '/admin/model') return send(response, 200, await models.update(input));
      if (route === '/admin/generate') return send(response, 200, await knowledge.generate(input, (source) => generateKnowledge(source, models)));
      if (route === '/internal/complete') {
        const result = await models.complete(validateInternalCompletion(input));
        return send(response, 200, { content: result.content });
      }
      const search = parseSearch(input);
      if (!search) return send(response, 400, { error: 'Use a nonempty query of at most 4000 characters, topK from 1 to 5, and an optional seed or published collection.' });
      return send(response, 200, await (search.collection === 'published' ? knowledge : store).search(search.query, search.topK));
    } catch (error) {
      const code = [400, 404, 408, 409, 413, 415, 422, 429, 503].includes(error?.status) ? error.status : 500;
      return send(response, code, { error: code < 500 ? error.message : code === 503 ? 'The course model is unavailable. Check the administrator model settings and retry; your draft and published index remain available.' : 'The local knowledge operation failed. Check the service and retry; the previous published index remains available.' });
    } finally { activeRequests--; }
  });
  server.requestTimeout = 25_000;
  server.headersTimeout = 10_000;
  return server;
}

async function main() {
  const port = Number(process.env.COURSEMENTOR_RAG_PORT ?? 4318);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid COURSEMENTOR_RAG_PORT.');
  const runtime = { store: undefined, knowledge: undefined, models: undefined, status: 'initializing', progress: 'Loading local corpus' };
  const server = createRagServer({ runtime });
  server.listen(port, '127.0.0.1', () => console.log(`Local RAG service: http://127.0.0.1:${port}`));
  server.on('error', (error) => { console.error(`Local RAG service could not listen (${error.code ?? 'unknown error'}).`); process.exitCode = 1; });
  try {
    runtime.store = await openStore({ onProgress: (message) => { runtime.progress = message; } });
    runtime.progress = 'Loading the published knowledge collection';
    runtime.knowledge = await openKnowledgeStore();
    runtime.models = await openModelStore();
    runtime.status = 'ready'; runtime.progress = 'Local embeddings and vector indexes ready';
    console.log(`Ready: ${runtime.store.manifest.chunkCount} seed passages and ${runtime.knowledge.health().chunkCount} published passages, ${MODEL}, ${DIMENSIONS} dimensions.`);
  } catch {
    runtime.status = 'error'; runtime.progress = 'Index setup failed. Check the local knowledge file and run npm run index in local-rag, then restart.';
    console.error(runtime.progress);
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => { console.error('Local retrieval could not start.'); process.exitCode = 1; });
