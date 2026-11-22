import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { purgePublishedSources } from '../index-cleanup.mjs';

async function temporary(t) {
  const base = path.resolve(os.tmpdir());
  const directory = await mkdtemp(path.join(base, 'coursementor-index-cleanup-'));
  t.after(async () => {
    const resolved = path.resolve(directory);
    if (path.dirname(resolved) !== base || !path.basename(resolved).startsWith('coursementor-index-cleanup-')) throw new Error('Unexpected cleanup path.');
    await rm(resolved, { recursive: true, force: true });
  });
  return directory;
}

async function cache(directory, items) {
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'index.json'), JSON.stringify({ version: 1, items }));
  return directory;
}

const item = (id, sourceId) => ({ id, vector: [1, 0], metadata: { content: 'Fixture passage.', ...(sourceId ? { sourceId } : {}) } });
const absent = filename => assert.rejects(access(filename), error => error.code === 'ENOENT');

test('deleted source vectors are removed from historical published caches while clean and fixed demo indexes survive', async t => {
  const root = await temporary(t), published = path.join(root, 'published');
  const metadata = await cache(path.join(published, 'a'.repeat(20)), [item('opaque-chunk', 'source-one')]);
  const imported = await cache(path.join(published, 'b'.repeat(20)), [item('source-one-p1'), item('other-p1')]);
  const generated = await cache(path.join(published, 'c'.repeat(20)), [item('source-one-g24')]);
  const seed = await cache(path.join(published, 'd'.repeat(20)), [item('seed-one')]);
  const clean = await cache(path.join(published, 'e'.repeat(20)), [item('source-one-extra-p1'), item('source-one-px'), item('source-onex-p1'), item('source-two-p1')]);
  const active = await cache(path.join(published, 'f'.repeat(20)), []);
  const fixed = await cache(path.join(root, '1'.repeat(20)), [item('seed-one')]);
  const unrelated = await cache(path.join(published, 'not-a-vector-cache'), [item('source-one-p1')]);
  assert.deepEqual(await purgePublishedSources(root, ['source-one', 'seed-one']), { removedIndexes: 4 });
  for (const directory of [metadata, imported, generated, seed]) await absent(directory);
  for (const directory of [clean, active, fixed, unrelated]) assert.ok((await readFile(path.join(directory, 'index.json'), 'utf8')).includes('items'));
  assert.deepEqual(await purgePublishedSources(root, ['source-one', 'seed-one']), { removedIndexes: 0 });
});

test('empty requests and absent published directories are idempotent; malformed requests fail', async t => {
  const root = await temporary(t);
  assert.deepEqual(await purgePublishedSources(root, []), { removedIndexes: 0 });
  assert.deepEqual(await purgePublishedSources(root, ['source-one']), { removedIndexes: 0 });
  assert.deepEqual(await purgePublishedSources(path.join(root, 'absent'), ['source-one']), { removedIndexes: 0 });
  for (const ids of [undefined, 'source-one', [''], [null], ['x'.repeat(129)]]) await assert.rejects(purgePublishedSources(root, ids), /requires source IDs/);
});

test('unreadable indexes fail visibly rather than reporting successful cleanup', async t => {
  const root = await temporary(t), directory = path.join(root, 'published', 'a'.repeat(20));
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'index.json'), '{broken');
  await assert.rejects(purgePublishedSources(root, ['source-one']), SyntaxError);
  await access(directory);
  await writeFile(path.join(directory, 'index.json'), '{"items":null}');
  await assert.rejects(purgePublishedSources(root, ['source-one']), /unreadable index/);
});

test('a published-root junction is rejected without touching its target', async t => {
  const root = await temporary(t), data = path.join(root, 'data'), outside = path.join(root, 'outside');
  await mkdir(data);
  await cache(path.join(outside, 'a'.repeat(20)), [item('source-one-p1')]);
  await symlink(outside, path.join(data, 'published'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(purgePublishedSources(data, ['source-one']), /unsafe filesystem path/);
  await access(path.join(outside, 'a'.repeat(20), 'index.json'));
});

test('cache directory and nested directory junctions are never followed or recursively deleted', async t => {
  const root = await temporary(t), data = path.join(root, 'data'), published = path.join(data, 'published');
  const outside = await cache(path.join(root, 'outside'), [item('source-one-p1')]);
  await mkdir(published, { recursive: true });
  const linkedCache = path.join(published, 'a'.repeat(20));
  await symlink(outside, linkedCache, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(purgePublishedSources(data, ['source-one']), /unsafe filesystem path/);
  await access(path.join(outside, 'index.json'));
  // Remove only the junction itself; the resolved target remains outside published.
  await rm(linkedCache);
  const directory = await cache(path.join(published, 'b'.repeat(20)), [item('source-one-g1')]);
  await symlink(outside, path.join(directory, 'linked-metadata'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(purgePublishedSources(data, ['source-one']), /unsafe filesystem path/);
  await access(path.join(outside, 'index.json'));
  await access(path.join(directory, 'index.json'));
});

test('a symlinked index file is rejected before its target is read or removed', async t => {
  const root = await temporary(t), published = path.join(root, 'published'), directory = path.join(published, 'a'.repeat(20));
  await mkdir(directory, { recursive: true });
  const outside = path.join(root, 'outside.json');
  const original = JSON.stringify({ items: [item('source-one-p1')] });
  await writeFile(outside, original);
  try { await symlink(outside, path.join(directory, 'index.json'), 'file'); }
  catch (error) { if (error.code === 'EPERM') { t.skip('File symlinks require Windows developer mode or privilege.'); return; } throw error; }
  await assert.rejects(purgePublishedSources(root, ['source-one']), /unsafe filesystem path/);
  assert.equal(await readFile(outside, 'utf8'), original);
});
