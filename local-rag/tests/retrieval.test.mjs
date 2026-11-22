import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalIndex } from 'vectra';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isLocalRequest, parseSearch } from '../http-validation.mjs';
import { passagesFromResults, validateSeed } from '../store.mjs';

test('rejects cross-origin browser requests and DNS rebinding hostnames', () => {
  assert.equal(isLocalRequest({ host: '127.0.0.1:4318' }), true);
  assert.equal(isLocalRequest({ host: 'localhost:4318', origin: 'http://localhost:3000' }), true);
  assert.equal(isLocalRequest({ host: 'evil.test:4318' }), false);
  assert.equal(isLocalRequest({ host: 'localhost:4318', origin: 'https://evil.test' }), false);
  assert.equal(isLocalRequest({ host: 'localhost:4318', origin: 'null' }), false);
});
test('bounds query and result count before embedding', () => {
  assert.deepEqual(parseSearch({ query: ' momentum ' }), { query: 'momentum', topK: 3 });
  for (const input of [null, [], { query: '' }, { query: 'a'.repeat(4001) }, { query: 'x', topK: 100 }, { query: 'x', topK: 1.2 }]) {
    assert.equal(parseSearch(input), null);
  }
});
test('rejects malformed and duplicate corpus sources', () => {
  const source = { id: 'state', title: 'State', url: 'https://example.org', kind: 'official-summary', content: 'Position and velocity.' };
  assert.equal(validateSeed({ schemaVersion: 1, corpusId: 'test', sources: [source] }).sources.length, 1);
  assert.throws(() => validateSeed({ schemaVersion: 1, corpusId: 'test', sources: [source, source] }));
  assert.throws(() => validateSeed({ schemaVersion: 1, corpusId: 'test', sources: [{ ...source, url: 'javascript:alert(1)' }] }));
});
test('Vectra persists cosine-ranked evidence and low similarity is excluded', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'coursementor-vectra-'));
  try {
    const index = new LocalIndex(folder);
    await index.createIndex({ version: 1 });
    const metadata = { title: 'Momentum', topic: 'Control', content: 'Momentum changes with actions.', ordinal: 1, sourceSection: 'Dynamics', url: 'https://example.org', kind: 'summary' };
    await index.batchInsertItems([
      { id: 'momentum', vector: [1, 0, 0], metadata },
      { id: 'unrelated', vector: [0, 1, 0], metadata: { ...metadata, ordinal: 2 } },
    ]);
    const reopened = new LocalIndex(folder);
    const results = await reopened.queryItems([1, 0, 0], 'momentum', 3);
    const passages = passagesFromResults(results);
    assert.equal(passages.length, 1);
    assert.equal(passages[0].documentId, 'momentum');
    assert.equal(passages[0].score, 1);
    assert.equal(passages[0].sourceUrl, 'https://example.org');
  } finally {
    // This path is produced by mkdtemp under the OS temp directory.
    assert.ok(path.resolve(folder).startsWith(path.resolve(tmpdir()) + path.sep));
    await rm(folder, { recursive: true, force: true });
  }
});
