import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { mkdtemp, mkdir, readFile, writeFile, readdir, lstat, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { openKnowledgeStore } from './knowledge-store.mjs';
import { openModelStore, validateInternalCompletion } from './model-store.mjs';
import { generateKnowledge } from './knowledge-generation.mjs';
import { adminConfigured } from './admin-auth.mjs';
import { parseSearch } from './http-validation.mjs';

const MAX_BYTES = 48 * 1024 * 1024;
const fail = (message, status = 503) => Object.assign(new Error(message), { status });
const validFile = (name) => /^(?:knowledge|provider)\.json$/.test(name)
  || /^published\/[a-f0-9]{20}\/(?:index|[a-f0-9-]{36})\.json$/.test(name);
const routes = {
  GET: ['/published/corpus', '/published/policy', '/published/model-status', '/admin/sources', '/admin/model', '/health'],
  POST: ['/search', '/admin/preview', '/admin/sources', '/admin/policy', '/admin/model', '/admin/generate', '/internal/complete'],
};

/** A private, bounded snapshot. No supplied pathname can escape the temp folder. */
export function validateSnapshot(value) {
  if (!value || value.schemaVersion !== 1 || !value.files || typeof value.files !== 'object' || Array.isArray(value.files)) throw fail('Invalid hosted knowledge snapshot.');
  const entries = Object.entries(value.files);
  if (entries.length > 5000 || entries.some(([name, content]) => !validFile(name) || typeof content !== 'string')
    || new Set(entries.filter(([name]) => name.startsWith('published/')).map(([name]) => name.split('/')[1])).size > 1
    || Buffer.byteLength(JSON.stringify(value)) > MAX_BYTES) throw fail('Invalid hosted knowledge snapshot.');
  return value;
}

async function readSnapshot(blob, pathname, token, signal) {
  const result = await blob.get(pathname, { access: 'private', useCache: false, token, abortSignal: signal });
  if (!result) return { files: {}, etag: undefined };
  if (result.statusCode !== 200 || !result.stream || !result.blob.etag || result.blob.size > MAX_BYTES) throw fail('Hosted knowledge could not be loaded.');
  const reader = result.stream.getReader();
  const chunks = []; let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > MAX_BYTES) { await reader.cancel(); throw fail('Hosted knowledge exceeds the storage limit.'); }
      chunks.push(item.value);
    }
  } finally { reader.releaseLock(); }
  // A compressed Blob GET can return W/"version" while the storage API uses
  // "version" for If-Match. Preserve the exact version and remove only the
  // HTTP representation's weak prefix; never replace it with a later HEAD.
  const etag = result.blob.etag.replace(/^W\//, '');
  return { ...validateSnapshot(JSON.parse(Buffer.concat(chunks).toString('utf8'))), etag };
}

async function hydrate(directory, files) {
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(directory, ...name.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, { flag: 'wx', mode: 0o600 });
  }
}

async function capture(directory, previous, knowledge) {
  const files = {};
  for (const name of ['knowledge.json', 'provider.json']) {
    try { files[name] = await readFile(path.join(directory, name), 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (knowledge) {
    const fingerprint = knowledge.health().fingerprint;
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw fail('The published index could not be saved.');
    const relative = `published/${fingerprint.slice(0, 20)}`;
    const folder = path.join(directory, ...relative.split('/'));
    for (const name of await readdir(folder)) {
      const relativeFile = `${relative}/${name}`;
      const stat = await lstat(path.join(folder, name));
      if (!validFile(relativeFile) || !stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES) throw fail('The published index contains unsupported files.');
      files[relativeFile] = await readFile(path.join(folder, name), 'utf8');
    }
  } else {
    // Changing the provider preserves exactly the previously published vectors.
    for (const [name, content] of Object.entries(previous.files)) if (name.startsWith('published/')) files[name] = content;
  }
  return validateSnapshot({ schemaVersion: 1, files });
}

/** Direct server-only dispatch. Every operation reads the latest private state.
 * A single conditional Blob write commits knowledge and its index together.
 * Injection points exercise races and failures without a cloud account/model bill.
 */
export function createHostedDispatcher({ blob = { get, put }, knowledgeFactory = openKnowledgeStore,
  modelFactory = openModelStore, generate = generateKnowledge } = {}) {
  return async function dispatch(route, options = {}, env = process.env) {
    const method = options.method ?? 'GET';
    if (!routes[method]?.includes(route)) throw fail('Not found.', 404);
    if (route.startsWith('/admin/') || route.startsWith('/internal/')) {
      if (!adminConfigured(env.COURSEMENTOR_ADMIN_TOKEN)) throw fail('Administrator access is not configured.');
      if (options.admin !== true) throw fail('Administrator authentication is required.', 401);
    }
    if (!env.BLOB_READ_WRITE_TOKEN) throw fail('Connect a private Vercel Blob store to this project.');
    const pathname = env.COURSEMENTOR_BLOB_PATH || 'coursementor/state.json';
    if (!/^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,180}\.json$/.test(pathname)) throw fail('Invalid hosted storage path.');
    const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(110_000)]) : AbortSignal.timeout(110_000);
    signal.throwIfAborted();
    const previous = await readSnapshot(blob, pathname, env.BLOB_READ_WRITE_TOKEN, signal);
    const directory = await mkdtemp(path.join(os.tmpdir(), 'coursementor-request-'));
    try {
      await hydrate(directory, previous.files);
      const modelRoute = ['/published/model-status', '/admin/model', '/internal/complete'].includes(route);
      const models = modelRoute || route === '/admin/generate' ? await modelFactory({ dataPath: directory,
        fetcher: (url, init = {}) => fetch(url, { ...init, signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal }),
      }) : undefined;
      const knowledge = modelRoute ? undefined : await knowledgeFactory({ dataPath: directory });
      const input = options.body;
      let result;
      if (method === 'GET') {
        if (route === '/published/corpus') result = knowledge.corpus();
        if (route === '/published/policy') result = { policy: knowledge.policy() };
        if (route === '/admin/sources') result = knowledge.state();
        if (route === '/health') result = knowledge.health();
        if (route === '/published/model-status') result = { configured: models.status().configured };
        if (route === '/admin/model') result = { model: models.status() };
      } else {
        if (route === '/admin/preview') result = await knowledge.preview(input);
        if (route === '/admin/sources') result = await knowledge.changeSource(input);
        if (route === '/admin/policy') result = await knowledge.setPolicy(input);
        if (route === '/admin/model') result = await models.update(input);
        if (route === '/admin/generate') result = await knowledge.generate(input, source => generate(source, models));
        if (route === '/internal/complete') result = { content: (await models.complete(validateInternalCompletion(input))).content };
        if (route === '/search') {
          const search = parseSearch(input);
          if (!search || search.collection !== 'published') throw fail('Select the published collection and provide a valid query.', 400);
          result = await knowledge.search(search.query, search.topK);
          // A source removed during embedding must not survive in this result.
          const current = await readSnapshot(blob, pathname, env.BLOB_READ_WRITE_TOKEN, signal);
          if (current.etag !== previous.etag) throw fail('Course material changed during retrieval. Please ask again.', 409);
        }
        if (route.startsWith('/admin/')) {
          signal.throwIfAborted();
          const snapshot = await capture(directory, previous, knowledge);
          try {
            await blob.put(pathname, JSON.stringify(snapshot), {
              access: 'private', token: env.BLOB_READ_WRITE_TOKEN, addRandomSuffix: false,
              contentType: 'application/json', abortSignal: signal,
              ...(previous.etag ? { allowOverwrite: true, ifMatch: previous.etag } : { allowOverwrite: false }),
            });
          } catch (error) {
            if (error instanceof BlobPreconditionFailedError || error?.name === 'BlobPreconditionFailedError'
              || /already exists/i.test(error?.message ?? '')) throw fail('Another administrator saved a change. Reload and try again.', 409);
            throw fail('The hosted update could not be confirmed. Reload before retrying.');
          }
        }
      }
      signal.throwIfAborted();
      return result;
    } finally {
      // mkdtemp owns this directory; never remove a caller-supplied path.
      const resolved = path.resolve(directory);
      const parent = path.resolve(os.tmpdir());
      if (path.dirname(resolved) === parent && path.basename(resolved).startsWith('coursementor-request-')) {
        await rm(resolved, { recursive: true, force: true }).catch(() => {});
      }
    }
  };
}

export const dispatchHostedService = createHostedDispatcher();

/** Explicit migration helper; never returns credentials through an HTTP route. */
export async function createLocalSnapshot(dataPath) {
  await readFile(path.join(dataPath, 'knowledge.json'), 'utf8');
  const knowledge = await openKnowledgeStore({ dataPath });
  return capture(dataPath, { files: {} }, knowledge);
}
