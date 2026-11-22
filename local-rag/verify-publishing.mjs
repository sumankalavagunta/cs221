// Opt-in integration check: uses the real local embedding model and Vectra.
// All source/state changes are confined to a newly created temporary directory.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openKnowledgeStore } from './knowledge-store.mjs';

const base = path.resolve(os.tmpdir());
const dataPath = await mkdtemp(path.join(base, 'coursementor-publishing-check-'));
try {
  const store = await openKnowledgeStore({ dataPath });
  const { source } = await store.preview({
    title: 'Original violet pendulum practice note',
    text: 'The violet pendulum stores energy in a compressed spring. Releasing the spring converts that stored energy into motion. The violet pendulum swings upward until its motion slows, storing gravitational potential energy. This is an original conceptual practice example.',
    description: 'An original integration-test source, never added to the user knowledge base.',
  });
  const query = 'How does the violet pendulum convert stored spring energy into motion?';
  assert.ok(!(await store.search(query)).passages.some((passage) => passage.documentId.startsWith(source.id)));
  await store.changeSource({ id: source.id, action: 'publish' });
  const published = await store.search(query);
  const found = published.passages.find((passage) => passage.documentId.startsWith(source.id));
  assert.ok(found, 'Real vector retrieval must find the newly published practice source.');
  const reopenedPublished = await openKnowledgeStore({ dataPath });
  assert.ok((await reopenedPublished.search(query)).passages.some((passage) => passage.documentId.startsWith(source.id)), 'Published vectors must remain searchable after reopening the store.');
  await store.changeSource({ id: source.id, action: 'exclude' });
  assert.ok(!(await store.search(query)).passages.some((passage) => passage.documentId.startsWith(source.id)));
  const restarted = await openKnowledgeStore({ dataPath });
  assert.equal(restarted.state().sources.find((item) => item.id === source.id).status, 'excluded');
  assert.ok(!(await restarted.search(query)).passages.some((passage) => passage.documentId.startsWith(source.id)));
  const originalText = 'The orange flywheel accumulates rotational kinetic energy as it spins. When a load is connected, the spinning wheel slows and transfers energy to the load. This example shows stored motion doing useful work.';
  const generatedText = 'A spinning orange flywheel stores rotational kinetic energy. Connecting a load transfers energy from the wheel to the load, slowing the wheel.';
  const generatedDraft = (await restarted.preview({ title: 'Orange flywheel', text: originalText })).source;
  const generated = (await restarted.generate({ id: generatedDraft.id }, async (draft) => ({ model: 'fixture/grounded-summary', passages: [{
    title: 'Flywheel energy transfer', content: generatedText,
    support: [{ sourceChunkId: draft.chunks[0].id, quote: 'The orange flywheel accumulates rotational kinetic energy as it spins.' }],
  }] }))).source;
  const generatedQuery = 'How does the orange flywheel transfer rotational energy to a load?';
  assert.ok(!(await restarted.search(generatedQuery)).passages.some((passage) => passage.documentId.startsWith(generated.id)));
  await restarted.changeSource({ id: generated.id, action: 'publish' });
  const generatedFound = (await restarted.search(generatedQuery)).passages.find((passage) => passage.documentId.startsWith(generated.id));
  assert.ok(generatedFound, 'Real vector search must retrieve the reviewed generated passage.');
  assert.equal(generatedFound.sourceType, 'ai-generated-summary');
  assert.equal(generatedFound.excerpt, generatedText);
  const reopenedGenerated = await openKnowledgeStore({ dataPath });
  assert.equal(reopenedGenerated.state().sources.find((item) => item.id === generated.id).originalChunks[0].content, originalText);
  assert.ok((await reopenedGenerated.search(generatedQuery)).passages.some((passage) => passage.documentId.startsWith(generated.id)));
  // Keep an unrelated published source while deleting generated knowledge and
  // its historical vectors; this also checks that cleanup is not a full reset.
  await reopenedGenerated.changeSource({ id: source.id, action: 'publish' });
  const readPublishedCaches = async () => Promise.all((await readdir(path.join(dataPath, 'published'), { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && /^[a-f0-9]{20}$/.test(entry.name))
    .map(entry => readFile(path.join(dataPath, 'published', entry.name, 'index.json'), 'utf8')));
  assert.ok((await readPublishedCaches()).some(contents => contents.includes(generated.id)), 'Published cache must contain the source before deletion.');
  const deletion = await reopenedGenerated.changeSource({ id: generated.id, action: 'delete' });
  assert.equal(deletion.deletedId, generated.id);
  assert.equal(deletion.warning, undefined);
  assert.ok(!(await reopenedGenerated.search(generatedQuery)).passages.some(passage => passage.documentId.startsWith(generated.id)));
  assert.ok((await reopenedGenerated.search(query)).passages.some(passage => passage.documentId.startsWith(source.id)), 'Deleting one source must retain unrelated vectors.');
  const stateAfterDeletion = await readFile(path.join(dataPath, 'knowledge.json'), 'utf8');
  assert.equal(stateAfterDeletion.includes(generated.id), false);
  assert.equal(stateAfterDeletion.includes(originalText), false);
  assert.equal(stateAfterDeletion.includes(generatedText), false);
  assert.ok((await readPublishedCaches()).every(contents => !contents.includes(generated.id)), 'Old published vector caches must not retain deleted passages.');
  const restartedAfterDelete = await openKnowledgeStore({ dataPath });
  assert.equal(restartedAfterDelete.state().sources.some(item => item.id === generated.id), false);
  assert.ok(!(await restartedAfterDelete.search(generatedQuery)).passages.some(passage => passage.documentId.startsWith(generated.id)));
  assert.ok((await restartedAfterDelete.search(query)).passages.some(passage => passage.documentId.startsWith(source.id)));
  await restartedAfterDelete.changeSource({ id: source.id, action: 'delete' });
  const empty = await openKnowledgeStore({ dataPath });
  assert.equal(empty.health().chunkCount, 0);
  assert.deepEqual(empty.state().sources, []);
  assert.deepEqual((await empty.search(query)).passages, []);
  console.log(JSON.stringify({ status: 'passed', model: published.model, dimensions: published.dimensions, publishedMatchCosine: found.score,
    generatedMatchCosine: generatedFound.score,
    checks: ['draft not searchable', 'new publication found by real vector search', 'published retrieval persists after restart', 'excluded source removed immediately', 'exclusion persists after restart', 'generated draft private until published', 'generated passage retrieved with correct source type', 'generated passage and original evidence persist after restart', 'deleted source absent from real vector retrieval', 'deleted generated and original text removed from state', 'historical published caches purged', 'unrelated published vectors retained', 'deletion persists after restart', 'last source deletion leaves empty persistent collection'] }, null, 2));
} finally {
  const resolved = path.resolve(dataPath);
  if (path.dirname(resolved) !== base || !path.basename(resolved).startsWith('coursementor-publishing-check-')) throw new Error('Unexpected integration cleanup path.');
  await rm(resolved, { recursive: true, force: true });
}
