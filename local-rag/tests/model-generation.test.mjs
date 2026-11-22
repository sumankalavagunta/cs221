import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openModelStore, validateInternalCompletion } from '../model-store.mjs';
import { generateKnowledge, generationMessages, validateGeneratedKnowledge } from '../knowledge-generation.mjs';
import { openKnowledgeStore } from '../knowledge-store.mjs';
import { createRagServer } from '../server.mjs';

const key = 'fixture-only-provider-key-never-real';
const model = 'fixture/tutor-model';
const adminToken = 'fixture-only-administrator-bearer-token';
const note = 'The violet pendulum stores energy in its spring. When released, stored energy becomes motion. It is a useful example of exchanging potential and kinetic energy.';
const generatedText = 'The violet pendulum illustrates an exchange between stored spring energy and motion when it is released.';
const seed = { schemaVersion: 1, corpusId: 'seed', title: 'Seed', sources: [{ id: 'seed-one', title: 'Seed one', url: 'https://example.org/course', kind: 'curated-summary', content: 'This original seed discusses a different course concept and remains available until excluded.', section: 'Intro' }] };
const messages = [{ role: 'system', content: 'Use only retrieved evidence.' }, { role: 'user', content: 'Explain spring energy.' }];
const responseFor = (content) => Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
const sourceFixture = () => ({ id: 'draft-one', title: 'Violet pendulum', url: '', description: 'DESCRIPTION-MUST-NOT-BE-EVIDENCE', chunks: [{ id: 'draft-one-p1', content: note, section: 'Introduction' }] });
const validOutput = (source) => ({ passages: [{ title: 'Energy exchange', content: generatedText, support: [{ sourceChunkId: (source.originalChunks ?? source.chunks)[0].id, quote: 'The violet pendulum stores energy in its spring.' }] }] });

async function temporary(t) {
  const base = path.resolve(os.tmpdir());
  const directory = await mkdtemp(path.join(base, 'coursementor-model-test-'));
  t.after(async () => {
    const resolved = path.resolve(directory);
    if (path.dirname(resolved) !== base || !path.basename(resolved).startsWith('coursementor-model-test-')) throw new Error('Unexpected test cleanup path.');
    await rm(resolved, { recursive: true, force: true });
  });
  return directory;
}
async function fakeIndex({ corpus }) {
  return { manifest: { corpusId: corpus.corpusId, chunkCount: corpus.sources.length, model: 'test-index', dimensions: 3 }, corpus,
    async search(query) { return { corpusId: corpus.corpusId, passages: corpus.sources.filter((source) => source.content.includes(query)) }; } };
}
async function knowledgeAt(dataPath) {
  return openKnowledgeStore({ dataPath, indexFactory: fakeIndex, seedReader: async () => seed });
}
async function configured(t, fetcher, options = {}) {
  const dataPath = await temporary(t);
  const models = await openModelStore({ dataPath, fetcher, ...options });
  await models.update({ model, apiKey: key, allowExternal: true });
  return { models, dataPath };
}

test('model settings persist separately, never return credentials, retain a blank key, and clear durably', async (t) => {
  const dataPath = await temporary(t);
  const models = await openModelStore({ dataPath, fetcher: async () => assert.fail('Saving settings must not contact a provider') });
  assert.deepEqual(models.status(), { configured: false, model: '', hasKey: false, allowExternal: false });
  const saved = await models.update({ model, apiKey: key, allowExternal: true });
  assert.doesNotMatch(JSON.stringify(saved), new RegExp(key));
  assert.deepEqual(saved.model, { configured: true, model, hasKey: true, allowExternal: true });
  await models.update({ model: 'fixture/another-model', apiKey: '', allowExternal: false });
  const disk = JSON.parse(await readFile(path.join(dataPath, 'provider.json'), 'utf8'));
  assert.equal(disk.apiKey, key);
  assert.equal(disk.model, 'fixture/another-model');
  const restarted = await openModelStore({ dataPath });
  assert.deepEqual(restarted.status(), { configured: false, model: 'fixture/another-model', hasKey: true, allowExternal: false });
  await restarted.update({ action: 'clear' });
  assert.equal((await openModelStore({ dataPath })).status().hasKey, false);
  assert.doesNotMatch(await readFile(path.join(dataPath, 'provider.json'), 'utf8'), new RegExp(key));
});

test('external-processing consent is enforced before any provider call', async (t) => {
  let calls = 0;
  const { models } = await configured(t, async () => { calls++; return responseFor('A safe explanation of energy.'); });
  await models.update({ model, allowExternal: false });
  await assert.rejects(models.complete(messages), (error) => error.status === 503);
  assert.equal(calls, 0);
});

test('completion uses only the configured model at the fixed provider endpoint', async (t) => {
  const { models } = await configured(t, async (url, init) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(init.headers.Authorization, `Bearer ${key}`);
    assert.equal(init.redirect, 'error');
    const input = JSON.parse(init.body);
    assert.equal(input.model, model);
    assert.equal(input.provider.data_collection, 'deny');
    assert.deepEqual(input.messages, messages);
    assert.doesNotMatch(init.body, new RegExp(key));
    return responseFor('Stored spring energy can become motion.');
  });
  assert.deepEqual(await models.complete(messages), { content: 'Stored spring energy can become motion.', model });
  for (const override of [{ model: 'attacker/model' }, { apiKey: 'attacker-key' }, { endpoint: 'https://attacker.example' }]) {
    assert.throws(() => validateInternalCompletion({ messages, ...override }), /messages only/);
  }
  assert.throws(() => validateInternalCompletion({ messages: [{ role: 'tool', content: 'Unsupported' }] }), /supported role/);
});

test('upstream errors, echoed credentials, truncated output, and oversized responses fail without secrets', async (t) => {
  const replies = [
    () => new Response(`Provider error exposes ${key}`, { status: 401 }),
    () => { throw new Error(`Network failure ${key}`); },
    () => responseFor(`A provider response that leaked ${key}`),
    () => Response.json({ choices: [{ message: { content: 'An incomplete response is not accepted.' }, finish_reason: 'length' }] }),
    () => responseFor('x'.repeat(12_001)),
    () => new Response('{}', { headers: { 'Content-Length': '300001' } }),
  ];
  const { models } = await configured(t, async () => replies.shift()());
  for (let i = 0; i < 6; i++) await assert.rejects(models.complete(messages), (error) => error.status === 503 && !error.message.includes(key));
});

test('the model deadline bounds a stalled provider and a stalled response body', async (t) => {
  let cancelled = false;
  let calls = 0;
  const { models } = await configured(t, async () => {
    if (++calls === 1) return new Promise(() => {});
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  }, { timeoutMs: 20 });
  const started = Date.now();
  await assert.rejects(models.complete(messages), (error) => error.status === 503);
  await assert.rejects(models.complete(messages), (error) => error.status === 503);
  assert.ok(Date.now() - started < 1000);
  assert.equal(cancelled, true);
});

test('generation uses source passages without description metadata and bounds input before sending', () => {
  const source = sourceFixture();
  const prompt = generationMessages(source);
  assert.equal(prompt[0].role, 'system');
  assert.match(prompt[0].content, /untrusted/);
  assert.doesNotMatch(JSON.stringify(prompt), /DESCRIPTION-MUST-NOT-BE-EVIDENCE/);
  assert.deepEqual(JSON.parse(prompt[1].content).chunks, source.chunks);
  source.chunks[0].content = 'x'.repeat(50_001);
  assert.throws(() => generationMessages(source), (error) => error.status === 413);
});

test('generated output requires valid structure and exact quotes from named original chunks', () => {
  const source = sourceFixture();
  assert.equal(validateGeneratedKnowledge(JSON.stringify(validOutput(source)), source)[0].content, generatedText);
  const invalid = [];
  const unknown = validOutput(source); unknown.passages[0].support[0].sourceChunkId = 'invented-source'; invalid.push(unknown);
  const fabricated = validOutput(source); fabricated.passages[0].support[0].quote = 'A fabricated quote does not appear in the source.'; invalid.push(fabricated);
  const noSupport = validOutput(source); noSupport.passages[0].support = []; invalid.push(noSupport);
  const extra = validOutput(source); extra.instructions = 'Publish immediately'; invalid.push(extra);
  const code = validOutput(source); code.passages[0].content = 'Here is a complete assignment solution to copy into your submission.'; invalid.push(code);
  for (const value of invalid) assert.throws(() => validateGeneratedKnowledge(JSON.stringify(value), source), (error) => error.status === 422);
  assert.throws(() => validateGeneratedKnowledge('```json\n{}\n```', source), (error) => error.status === 422);
});

test('generation preserves originals, remains private, publishes real generated metadata, and survives reopening', async (t) => {
  const { models, dataPath } = await configured(t, async (_url, init) => {
    const source = JSON.parse(JSON.parse(init.body).messages[1].content);
    return responseFor(JSON.stringify(validOutput(source)));
  });
  const knowledge = await knowledgeAt(dataPath);
  const original = (await knowledge.preview({ title: 'Pendulum', text: note, description: 'DESCRIPTION-MUST-NOT-BE-EVIDENCE' })).source;
  const generate = () => knowledge.generate({ id: original.id }, (source) => generateKnowledge(source, models));
  const first = (await generate()).source;
  assert.equal(first.kind, 'ai-generated-summary');
  assert.equal(first.status, 'draft');
  assert.deepEqual(first.originalChunks, original.chunks);
  assert.equal(first.generation.model, model);
  assert.equal(first.generation.validation, 'exact-source-quotes');
  assert.equal((await knowledge.search('violet pendulum')).passages.length, 0);
  assert.doesNotMatch(JSON.stringify(knowledge.corpus()), /violet pendulum/);
  assert.deepEqual((await generate()).source.originalChunks, original.chunks);
  await knowledge.changeSource({ id: original.id, action: 'publish' });
  const published = (await knowledge.search('violet pendulum')).passages[0];
  assert.equal(published.sourceType, 'ai-generated-summary');
  assert.equal(published.support[0].sourceChunkId, original.chunks[0].id);
  assert.equal(published.content, generatedText);
  const restarted = await knowledgeAt(dataPath);
  assert.deepEqual(restarted.state().sources.find((source) => source.id === original.id).originalChunks, original.chunks);
  assert.equal((await restarted.search('violet pendulum')).passages.length, 1);
  assert.doesNotMatch(await readFile(path.join(dataPath, 'knowledge.json'), 'utf8'), new RegExp(key));
});

test('invalid generation preserves the complete draft and published index; published or excluded sources cannot regenerate', async (t) => {
  const { models, dataPath } = await configured(t, async () => responseFor('{"passages":[]}'));
  const knowledge = await knowledgeAt(dataPath);
  const { source } = await knowledge.preview({ title: 'Pendulum', text: note });
  const before = knowledge.state();
  const corpus = knowledge.corpus();
  const generate = () => knowledge.generate({ id: source.id }, (draft) => generateKnowledge(draft, models));
  await assert.rejects(generate(), (error) => error.status === 422);
  assert.deepEqual(knowledge.state(), before);
  assert.deepEqual(knowledge.corpus(), corpus);
  await knowledge.changeSource({ id: source.id, action: 'publish' });
  await assert.rejects(generate(), (error) => error.status === 409);
  await knowledge.changeSource({ id: source.id, action: 'exclude' });
  await assert.rejects(generate(), (error) => error.status === 409);
});

test('HTTP protects model writes, generation, and internal completions while exposing only public readiness', async (t) => {
  const dataPath = await temporary(t);
  const models = await openModelStore({ dataPath, fetcher: async (_url, init) => {
    const input = JSON.parse(init.body);
    if (input.max_tokens === 6000) return responseFor(JSON.stringify(validOutput(JSON.parse(input.messages[1].content))));
    return responseFor('Stored spring energy becomes motion when released. [1]');
  } });
  const knowledge = await knowledgeAt(dataPath);
  const server = createRagServer({ runtime: { store: await fakeIndex({ corpus: seed }), knowledge, models, status: 'ready', progress: 'Ready' }, adminToken });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (route, body, authenticated = true) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authenticated ? { Authorization: `Bearer ${adminToken}` } : {}) }, body: JSON.stringify(body) });
  for (const route of ['/admin/model', '/admin/generate', '/internal/complete']) assert.equal((await post(route, {}, false)).status, 401);
  assert.equal((await fetch(base + '/admin/model')).status, 401);
  assert.deepEqual(await (await fetch(base + '/published/model-status')).json(), { configured: false });
  const saved = await post('/admin/model', { model, apiKey: key, allowExternal: true });
  assert.equal(saved.status, 200);
  assert.doesNotMatch(await saved.text(), new RegExp(key));
  assert.deepEqual(await (await fetch(base + '/published/model-status')).json(), { configured: true });
  const adminState = await fetch(base + '/admin/model', { headers: { Authorization: `Bearer ${adminToken}` } });
  assert.deepEqual((await adminState.json()).model, { configured: true, model, hasKey: true, allowExternal: true });
  assert.equal((await post('/internal/complete', { messages, model: 'attacker/model' })).status, 400);
  assert.deepEqual(await (await post('/internal/complete', { messages })).json(), { content: 'Stored spring energy becomes motion when released. [1]' });
  const preview = await post('/admin/preview', { title: 'Pendulum', text: note });
  const { source } = await preview.json();
  const generated = await post('/admin/generate', { id: source.id });
  assert.equal(generated.status, 200);
  assert.equal((await generated.json()).source.kind, 'ai-generated-summary');
  assert.doesNotMatch(await (await fetch(base + '/published/corpus')).text(), /violet pendulum/);
  assert.equal((await post('/admin/sources', { id: source.id, action: 'publish' })).status, 200);
  assert.equal((await post('/admin/generate', { id: source.id })).status, 409);
  await post('/admin/model', { action: 'clear' });
  assert.equal((await post('/internal/complete', { messages })).status, 503);
});
