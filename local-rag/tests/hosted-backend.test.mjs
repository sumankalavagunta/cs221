import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createHostedDispatcher, validateSnapshot } from '../hosted-backend.mjs';

const env = { BLOB_READ_WRITE_TOKEN: 'test-private-store', COURSEMENTOR_ADMIN_TOKEN: 'test-admin-token-1234567890' };
const hash = 'a'.repeat(64);
function fixture() {
  let value = null; let version = 0; let failWrite = false;
  const blob = {
    async get(_name, options) {
      assert.equal(options.access, 'private'); assert.equal(options.useCache, false);
      if (value === null) return null;
      const bytes = Buffer.from(value);
      return { statusCode: 200, blob: { etag: `W/"${version}"`, size: bytes.length }, stream: new Response(bytes).body };
    },
    async put(_name, body, options) {
      assert.equal(options.access, 'private'); assert.equal(options.addRandomSuffix, false);
      if (failWrite) throw new Error('storage failure');
      if (value !== null && (!options.allowOverwrite || options.ifMatch !== `"${version}"`)) {
        throw Object.assign(new Error('conflict'), { name: 'BlobPreconditionFailedError' });
      }
      value = body; version++; return { etag: String(version) };
    },
  };
  let waitForUpdate = null;
  const knowledgeFactory = async ({ dataPath }) => {
    const filename = path.join(dataPath, 'knowledge.json');
    let state = JSON.parse(await readFile(filename, 'utf8').catch(() => '{"revision":0,"sources":[]}'));
    const folder = path.join(dataPath, 'published', hash.slice(0, 20));
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'index.json'), JSON.stringify(state.sources));
    async function save(input) {
      if (waitForUpdate) await waitForUpdate();
      state = { revision: state.revision + 1, sources: input.sources ?? [] };
      await writeFile(filename, JSON.stringify(state));
      await writeFile(path.join(folder, 'index.json'), JSON.stringify(state.sources));
      return state;
    }
    return { health: () => ({ fingerprint: hash }), state: () => state, corpus: () => state,
      policy: () => ({ courseName: 'Example' }), preview: save, changeSource: save,
      search: async () => ({ passages: state.sources }), setPolicy: save };
  };
  return { blob, knowledgeFactory, setBarrier: callback => { waitForUpdate = callback; },
    failWrites: () => { failWrite = true; }, snapshot: () => JSON.parse(value), version: () => version };
}
const mutate = (sources) => ({ method: 'POST', admin: true, body: { sources } });

test('hosted snapshot rejects traversal, alternate indexes and non-text files', () => {
  for (const files of [{ '../provider.json': '{}' }, { 'published/x/index.json': '{}' }, { 'provider.json': {} },
    { [`published/${'a'.repeat(20)}/index.json`]: '{}', [`published/${'b'.repeat(20)}/index.json`]: '{}' }]) {
    assert.throws(() => validateSnapshot({ schemaVersion: 1, files }));
  }
});
test('hosted admin authentication is checked before storage access', async () => {
  let reads = 0;
  const dispatch = createHostedDispatcher({ blob: { get() { reads++; } } });
  await assert.rejects(dispatch('/admin/sources', {}, env), { status: 401 });
  assert.equal(reads, 0);
});
test('published knowledge and vectors survive a new dispatcher and deletion', async () => {
  const f = fixture();
  await createHostedDispatcher(f)('/admin/preview', mutate(['published passage']), env);
  const second = createHostedDispatcher(f);
  assert.deepEqual((await second('/published/corpus', {}, env)).sources, ['published passage']);
  await second('/admin/sources', mutate([]), env);
  const saved = f.snapshot();
  assert.deepEqual(JSON.parse(saved.files['knowledge.json']).sources, []);
  assert.deepEqual(JSON.parse(saved.files[`published/${hash.slice(0, 20)}/index.json`]), []);
});
test('concurrent first saves cannot overwrite each other', async () => {
  const f = fixture(); let release; let arrivals = 0;
  const barrier = new Promise(resolve => { release = resolve; });
  f.setBarrier(async () => { if (++arrivals === 2) release(); await barrier; });
  const outcomes = await Promise.allSettled([
    createHostedDispatcher(f)('/admin/preview', mutate(['one']), env),
    createHostedDispatcher(f)('/admin/preview', mutate(['two']), env),
  ]);
  assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(item => item.status === 'rejected').reason.status, 409);
  assert.equal(f.version(), 1);
});
test('concurrent existing saves use the observed ETag', async () => {
  const f = fixture(); await createHostedDispatcher(f)('/admin/preview', mutate(['original']), env);
  let release; let arrivals = 0; const barrier = new Promise(resolve => { release = resolve; });
  f.setBarrier(async () => { if (++arrivals === 2) release(); await barrier; });
  const results = await Promise.allSettled([1, 2].map(n => createHostedDispatcher(f)('/admin/sources', mutate([n]), env)));
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(results.find(item => item.status === 'rejected').reason.status, 409);
});
test('a failed cloud commit preserves previously published knowledge and vectors', async () => {
  const f = fixture(); const dispatch = createHostedDispatcher(f);
  await dispatch('/admin/preview', mutate(['original']), env);
  f.failWrites();
  await assert.rejects(dispatch('/admin/sources', mutate(['unsaved']), env), { status: 503 });
  assert.deepEqual((await dispatch('/published/corpus', {}, env)).sources, ['original']);
});
test('pre-aborted requests do not read or persist state', async () => {
  const f = fixture();
  await assert.rejects(createHostedDispatcher(f)('/admin/preview', { ...mutate([]), signal: AbortSignal.abort() }, env));
  assert.equal(f.version(), 0);
});
