import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openKnowledgeStore } from '../knowledge-store.mjs';
import { createRagServer } from '../server.mjs';

const seed = { schemaVersion: 1, corpusId: 'deletion-fixture', title: 'Deletion fixture', sources: [{
  id: 'retained-seed', title: 'Retained note', url: 'https://example.org/course', kind: 'curated-summary',
  content: 'The retained anchor example illustrates an unrelated concept and must remain available after another source is deleted.', section: 'Introduction',
}] };
const note = 'The deletion pendulum stores energy in a compressed spring. Releasing the spring transforms its stored energy into motion.';
async function fakeIndex({ corpus }) {
  return { manifest: { corpusId: corpus.corpusId, chunkCount: corpus.sources.length }, corpus,
    async search(query) { return { passages: corpus.sources.filter(source => source.content.includes(query)).map(source => ({ documentId: source.id, excerpt: source.content })) }; } };
}
async function temporary(t) {
  const base = path.resolve(os.tmpdir());
  const directory = await mkdtemp(path.join(base, 'coursementor-deletion-test-'));
  t.after(async () => {
    if (path.dirname(path.resolve(directory)) !== base || !path.basename(directory).startsWith('coursementor-deletion-test-')) throw new Error('Unexpected deletion-test cleanup path.');
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}
const optionsAt = dataPath => ({ dataPath, indexFactory: fakeIndex, seedReader: async () => structuredClone(seed) });

test('new published knowledge collections start empty without automatically adding demo passages', async t => {
  const dataPath = await temporary(t);
  const store = await openKnowledgeStore({ dataPath, indexFactory: fakeIndex });
  assert.deepEqual(store.state().sources, []);
  assert.equal(store.health().chunkCount, 0);
  assert.deepEqual((await store.search('Mountain Car')).passages, []);
  assert.deepEqual((await openKnowledgeStore({ dataPath, indexFactory: fakeIndex })).state().sources, []);
});

for (const status of ['draft', 'published', 'excluded']) {
  test(`deleting a ${status} source removes its passages and persists while retaining other sources`, async t => {
    const dataPath = await temporary(t);
    const options = optionsAt(dataPath);
    const store = await openKnowledgeStore(options);
    const { source } = await store.preview({ title: 'Deletion pendulum', text: note });
    if (status !== 'draft') await store.changeSource({ id: source.id, action: 'publish' });
    if (status === 'excluded') await store.changeSource({ id: source.id, action: 'exclude' });
    if (status === 'published') assert.equal((await store.search('deletion pendulum')).passages.length, 1);
    const result = await store.changeSource({ id: source.id, action: 'delete' });
    assert.equal(result.deletedId, source.id);
    assert.equal(result.chunkCount, 1);
    assert.equal(result.warning, undefined);
    assert.equal(store.state().sources.some(item => item.id === source.id), false);
    assert.deepEqual((await store.search('deletion pendulum')).passages, []);
    assert.equal((await store.search('retained anchor')).passages.length, 1);
    const stored = await readFile(path.join(dataPath, 'knowledge.json'), 'utf8');
    assert.equal(stored.includes(source.id), false);
    assert.equal(stored.includes(note), false);
    const restarted = await openKnowledgeStore(options);
    assert.equal(restarted.state().sources.some(item => item.id === source.id), false);
    assert.deepEqual((await restarted.search('deletion pendulum')).passages, []);
    assert.equal((await restarted.search('retained anchor')).passages.length, 1);
  });
}

test('deleting a generated source removes generated passages and retained original evidence', async t => {
  const dataPath = await temporary(t);
  const store = await openKnowledgeStore(optionsAt(dataPath));
  const { source } = await store.preview({ title: 'Deletion pendulum', text: note });
  const content = 'Releasing the deletion pendulum spring converts stored energy into motion.';
  await store.generate({ id: source.id }, async draft => ({ model: 'fixture/deletion', passages: [{ title: 'Spring energy', content,
    support: [{ sourceChunkId: draft.chunks[0].id, quote: 'The deletion pendulum stores energy in a compressed spring.' }],
  }] }));
  await store.changeSource({ id: source.id, action: 'publish' });
  assert.equal(store.state().sources.find(item => item.id === source.id).originalChunks[0].content, note);
  await store.changeSource({ id: source.id, action: 'delete' });
  const persisted = await readFile(path.join(dataPath, 'knowledge.json'), 'utf8');
  assert.equal(persisted.includes(source.id), false);
  assert.equal(persisted.includes(note), false);
  assert.equal(persisted.includes(content), false);
  assert.deepEqual((await store.search('deletion pendulum')).passages, []);
});

test('deleting the final seeded source leaves an empty searchable collection after restart', async t => {
  const dataPath = await temporary(t);
  const options = optionsAt(dataPath);
  const store = await openKnowledgeStore(options);
  const result = await store.changeSource({ id: 'retained-seed', action: 'delete' });
  assert.equal(result.chunkCount, 0);
  assert.deepEqual(store.state().sources, []);
  assert.deepEqual(store.corpus().sources, []);
  const restarted = await openKnowledgeStore(options);
  assert.deepEqual(restarted.state().sources, []);
  assert.deepEqual((await restarted.search('retained anchor')).passages, []);
  await assert.rejects(restarted.changeSource({ id: 'retained-seed', action: 'delete' }), error => error.status === 404);
});

test('a failed replacement index leaves the published source and persistent state unchanged', async t => {
  const dataPath = await temporary(t);
  let fail = false;
  const store = await openKnowledgeStore({ ...optionsAt(dataPath), indexFactory: async options => {
    if (fail) throw new Error('Simulated deletion index failure');
    return fakeIndex(options);
  } });
  const { source } = await store.preview({ title: 'Deletion pendulum', text: note });
  await store.changeSource({ id: source.id, action: 'publish' });
  const before = store.state();
  const persisted = await readFile(path.join(dataPath, 'knowledge.json'), 'utf8');
  fail = true;
  await assert.rejects(store.changeSource({ id: source.id, action: 'delete' }), /Simulated deletion index failure/);
  assert.deepEqual(store.state(), before);
  assert.equal(await readFile(path.join(dataPath, 'knowledge.json'), 'utf8'), persisted);
  assert.equal((await store.search('deletion pendulum')).passages.length, 1);
});

test('cache cleanup failures are reported after deletion and retried without restoring deleted knowledge', async t => {
  const dataPath = await temporary(t);
  const attempts = [];
  const store = await openKnowledgeStore({ ...optionsAt(dataPath), indexCleaner: async (directory, ids) => {
    assert.equal(directory, dataPath);
    attempts.push([...ids]);
    throw new Error('Simulated cache lock');
  } });
  const { source } = await store.preview({ title: 'Deletion pendulum', text: note });
  await store.changeSource({ id: source.id, action: 'publish' });
  const result = await store.changeSource({ id: source.id, action: 'delete' });
  assert.equal(result.deletedId, source.id);
  assert.match(result.warning, /deleted/i);
  assert.equal(store.state().cleanupPending, true);
  assert.equal(store.health().cleanupPending, true);
  assert.equal(store.state().sources.some(item => item.id === source.id), false);
  assert.deepEqual((await store.search('deletion pendulum')).passages, []);
  const persisted = JSON.parse(await readFile(path.join(dataPath, 'knowledge.json'), 'utf8'));
  assert.deepEqual(persisted.pendingIndexDeletes, [source.id]);
  assert.deepEqual(attempts, [[source.id]]);
  const retries = [];
  const restarted = await openKnowledgeStore({ ...optionsAt(dataPath), indexCleaner: async (directory, ids) => {
    assert.equal(directory, dataPath);
    retries.push([...ids]);
  } });
  assert.deepEqual(retries, [[source.id]]);
  assert.equal(restarted.state().cleanupPending, false);
  assert.equal(restarted.health().cleanupPending, false);
  assert.equal(restarted.state().sources.some(item => item.id === source.id), false);
  assert.deepEqual((await restarted.search('deletion pendulum')).passages, []);
  assert.equal((await readFile(path.join(dataPath, 'knowledge.json'), 'utf8')).includes(source.id), false);
});

test('invalid deletion requests are rejected without altering the collection', async t => {
  const store = await openKnowledgeStore(optionsAt(await temporary(t)));
  const before = store.state();
  for (const input of [null, [], { action: 'delete' }, { id: '', action: 'delete' }, { id: 42, action: 'delete' }, { id: 'x'.repeat(129), action: 'delete' }]) {
    await assert.rejects(store.changeSource(input), error => error.status === 400);
  }
  await assert.rejects(store.changeSource({ id: 'missing', action: 'delete' }), error => error.status === 404);
  assert.deepEqual(store.state(), before);
});

test('HTTP source deletion requires admin authentication and removes published retrieval', async t => {
  const knowledge = await openKnowledgeStore(optionsAt(await temporary(t)));
  const { source } = await knowledge.preview({ title: 'Deletion pendulum', text: note });
  await knowledge.changeSource({ id: source.id, action: 'publish' });
  const token = 'deletion-test-only-administrator-key';
  const server = createRagServer({ runtime: { store: await fakeIndex({ corpus: seed }), knowledge, status: 'ready', progress: 'Ready' }, adminToken: token });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const body = JSON.stringify({ id: source.id, action: 'delete' });
  assert.equal((await fetch(`${base}/admin/sources`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status, 401);
  assert.equal(knowledge.state().sources.some(item => item.id === source.id), true);
  const removed = await fetch(`${base}/admin/sources`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body });
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).deletedId, source.id);
  assert.equal((await (await fetch(`${base}/published/corpus`)).json()).sources.some(item => item.sourceId === source.id), false);
  const search = await fetch(`${base}/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'deletion pendulum', collection: 'published' }) });
  assert.deepEqual((await search.json()).passages, []);
});
