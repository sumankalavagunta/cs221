/* Start npm run demo:qa:models. Real vectors/storage, mocked provider transport. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const baseURL = process.env.QA_BASE_URL || 'http://127.0.0.1:5174';
const artifacts = path.join(__dirname, '..', 'outputs', 'admin-student-qa');
const checks = [], errors = [];
const title = `Violet Pendulum practice ${Date.now()}`;
const note = 'This original practice note describes the Violet Pendulum device. The Violet Pendulum stores energy in a spring before release. When released, the stored spring energy becomes motion. The violet latch controls when release begins. This is an illustrative practice device, not a graded assignment.';
const question = 'How does the Violet Pendulum store energy before release?';
const fakeKey = 'qa-provider-fixture-key-with-no-external-requests';
let draft;
async function check(label, run) { await run(); checks.push(label); console.log(`PASS ${label}`); }
async function fit(page, label) {
  await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  const width = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
  assert.ok(width.document <= width.viewport + 1, `${label} horizontal overflow`);
}
async function setup(context) {
  const page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/models', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"models":[{"id":"qa/test-model","name":"QA provider fixture"}]}' }));
  return page;
}
async function post(page, endpoint, body) {
  return page.evaluate(async ({ endpoint, body }) => {
    const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }, { endpoint, body });
}
async function ask(page, text = question, status = 200) {
  const count = await page.locator('.student-message.assistant').count();
  await page.getByRole('textbox', { name: 'Ask a question', exact: true }).fill(text);
  const pending = page.waitForResponse(response => response.url().endsWith('/api/student/tutor') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send question', exact: true }).click();
  const response = await pending; assert.equal(response.status(), status);
  assert.deepEqual(Object.keys(response.request().postDataJSON()).sort(), ['history', 'learnerLevel', 'mode', 'question']);
  if (status === 200) await page.locator('.student-message.assistant').nth(count).waitFor();
  else await page.getByRole('alert').waitFor();
  return response.json();
}
const tab = (page, name) => page.getByRole('navigation', { name: 'Admin navigation' }).getByRole('button', { name, exact: true }).click();
async function action(page, name, endpoint) {
  const pending = page.waitForResponse(response => response.url().endsWith(endpoint) && response.request().method() === 'POST');
  await page.getByRole('button', { name, exact: true }).click();
  const response = await pending, body = await response.json();
  assert.equal(response.status(), 200, body.error || endpoint); return body;
}
async function main() {
  await fs.mkdir(artifacts, { recursive: true });
  const vars = await fs.readFile(path.join(__dirname, '..', '.dev.vars.qa'), 'utf8');
  const token = vars.match(/^COURSEMENTOR_ADMIN_TOKEN=(.+)$/m)?.[1].trim();
  assert.ok(token?.length >= 24, 'Start npm run demo:qa:models first');
  assert.equal(new URL(baseURL).port, '5174', 'Mutation checks require isolated QA');
  const health = await (await fetch('http://127.0.0.1:4319/health')).json();
  assert.match(health.progress, /QA provider fixture/, 'Start demo:qa:models; a real provider must never be used by this suite.');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let admin, student;
  try {
    const adminContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    admin = await setup(adminContext);
    student = await setup(await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' }));
    await admin.goto(`${baseURL}/admin`, { waitUntil: 'networkidle' });
    await student.goto(`${baseURL}/student`, { waitUntil: 'networkidle' });
    await check('admin authentication and a student view without model/source setup', async () => {
      for (const endpoint of ['model', 'sources']) assert.equal((await student.request.get(`${baseURL}/api/admin/${endpoint}`)).status(), 401);
      assert.equal((await post(student, '/api/admin/generate', { id: 'forged' })).status, 401);
      assert.equal(await student.getByRole('button', { name: 'Connect model' }).count(), 0);
      assert.equal(await student.getByRole('button', { name: 'Published sources' }).count(), 0);
      assert.equal(await student.getByRole('combobox').count(), 0);
      assert.equal(await student.getByRole('button', { name: 'Send question' }).isDisabled(), true);
      await admin.getByLabel('Admin access key', { exact: true }).fill(token);
      await admin.getByRole('button', { name: 'Sign in', exact: true }).click();
      await admin.getByRole('heading', { name: 'Source collection', exact: true }).waitFor();
      assert.ok((await adminContext.cookies()).some(cookie => cookie.name === 'coursementor_admin' && cookie.httpOnly));
    });
    await check('admin model configuration persists without exposing its key', async () => {
      await tab(admin, 'Model settings');
      await admin.getByLabel('OpenRouter API key', { exact: false }).fill(fakeKey);
      await admin.getByLabel('Answer model', { exact: false }).fill('qa/test-model');
      await admin.getByRole('checkbox', { name: 'Enable external model processing' }).check();
      const saved = await action(admin, 'Save model settings', '/api/admin/model');
      assert.equal(saved.model.configured, true); assert.equal(JSON.stringify(saved).includes(fakeKey), false);
      assert.equal((await admin.evaluate(() => JSON.stringify(localStorage))).includes(fakeKey), false);
      await admin.reload({ waitUntil: 'networkidle' }); await tab(admin, 'Model settings');
      assert.equal(await admin.getByLabel('OpenRouter API key', { exact: false }).inputValue(), '');
      assert.equal(await admin.getByLabel('Answer model', { exact: false }).inputValue(), 'qa/test-model');
      const status = await (await student.request.get(`${baseURL}/api/student/status`)).json();
      assert.deepEqual(Object.keys(status).sort(), ['courseName', 'ready']); assert.equal(status.ready, true);
      await fit(admin, 'desktop model settings'); await admin.screenshot({ path: path.join(artifacts, 'admin-model-settings.png'), fullPage: true });
      await student.reload({ waitUntil: 'networkidle' }); await student.screenshot({ path: path.join(artifacts, 'student-welcome.png'), fullPage: true });
    });
    await check('source preview stays private and separates description from evidence', async () => {
      await tab(admin, 'Knowledge base'); await admin.getByRole('button', { name: 'Paste content', exact: true }).click();
      await admin.getByLabel('Source title', { exact: true }).fill(title);
      await admin.getByLabel('Content description', { exact: false }).fill('METADATA-ONLY-DO-NOT-INDEX');
      await admin.getByLabel('Source content', { exact: false }).fill(note);
      draft = (await action(admin, 'Prepare preview', '/api/admin/preview')).source;
      assert.equal(draft.status, 'draft');
      assert.equal(JSON.stringify(await (await student.request.get(`${baseURL}/api/knowledge`)).json()).includes(title), false);
    });
    await check('generated draft has source quotes, original text, and downloadable seed JSON', async () => {
      draft = (await action(admin, 'Generate knowledge', '/api/admin/generate')).source;
      assert.equal(draft.kind, 'ai-generated-summary'); assert.equal(draft.status, 'draft');
      assert.equal(draft.generation.model, 'qa/test-model'); assert.equal(draft.originalChunks[0].content, note);
      assert.ok(draft.originalChunks[0].content.includes(draft.chunks[0].support[0].quote));
      assert.equal(JSON.stringify(draft.chunks).includes('METADATA-ONLY'), false);
      await admin.getByRole('dialog').getByText(/SUPPORTING SOURCE QUOTE/).first().waitFor();
      assert.match(await admin.getByRole('dialog').innerText(), /SUPPORTING SOURCE QUOTE/);
      const download = admin.waitForEvent('download'); await admin.getByRole('button', { name: 'Download seed JSON' }).click();
      const file = await download, seed = JSON.parse(await fs.readFile(await file.path(), 'utf8'));
      assert.equal(seed.schemaVersion, 1); assert.equal(seed.sources[0].content, draft.chunks[0].content);
      assert.equal(JSON.stringify(seed).includes(fakeKey), false);
      await fit(admin, 'generated source review'); await admin.screenshot({ path: path.join(artifacts, 'admin-generated-review.png'), fullPage: true });
    });
    await check('published generated passages are embedded and used for student model answers', async () => {
      await action(admin, 'Publish source', '/api/admin/sources'); await admin.getByRole('button', { name: 'Close preview', exact: true }).click();
      const answer = await ask(student);
      assert.equal(answer.provider, 'live'); assert.equal(answer.retrieval.dimensions, 384);
      assert.ok(answer.citations.some(source => source.documentId.startsWith(draft.id)));
      assert.equal(await student.locator('.student-answer-sources').first().getAttribute('open'), null);
      await student.locator('.student-answer-sources summary').first().click(); await student.locator('.student-citations button').first().click();
      assert.match(await student.getByRole('dialog').innerText(), /Violet Pendulum/);
      await student.getByRole('button', { name: 'Back to conversation' }).click();
      await fit(student, 'desktop answer'); await student.screenshot({ path: path.join(artifacts, 'student-answer.png'), fullPage: true });
    });
    await check('provider errors preserve the question without substituting sample excerpts', async () => {
      const count = await student.locator('.student-message.assistant').count(), text = `${question} QA_PROVIDER_FAILURE`;
      await ask(student, text, 503);
      assert.equal(await student.getByRole('textbox', { name: 'Ask a question' }).inputValue(), text);
      assert.equal(await student.locator('.student-message.assistant').count(), count);
      await student.getByRole('button', { name: 'New conversation' }).click();
    });
    await check('excluded generated sources are absent from subsequent retrieval', async () => {
      await admin.getByRole('textbox', { name: 'Search knowledge sources' }).fill(title);
      await admin.getByRole('button', { name: `Review ${title}`, exact: true }).click();
      await action(admin, 'Exclude source', '/api/admin/sources'); await admin.getByRole('button', { name: 'Close preview', exact: true }).click();
      assert.equal((await ask(student)).citations.some(source => source.documentId.startsWith(draft.id)), false);
    });
    await check('public URL imports retain provenance and private addresses are rejected', async () => {
      await admin.getByRole('button', { name: 'Source link', exact: true }).click();
      await admin.getByLabel('Source title', { exact: true }).fill('Mountain Car URL import QA');
      await admin.getByLabel('Source URL', { exact: false }).fill('https://stanford-cs221.github.io/autumn2026/assignments/hw4_mountaincar/index.html');
      const source = (await action(admin, 'Prepare preview', '/api/admin/preview')).source;
      assert.ok(source.chunks.length > 1); assert.match(source.url, /hw4_mountaincar/);
      await admin.getByRole('button', { name: 'Close preview', exact: true }).click();
      assert.equal((await post(admin, '/api/admin/preview', { title: 'Private URL', url: 'http://127.0.0.1:4319/admin/model' })).status, 400);
    });
    await check('390px student Q&A, generated review, and model settings fit', async () => {
      const mobile = await setup(await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }));
      await mobile.goto(`${baseURL}/student`, { waitUntil: 'networkidle' }); await fit(mobile, 'mobile welcome');
      await ask(mobile, 'Why does Mountain Car sometimes move away from the goal?'); await fit(mobile, 'mobile answer');
      await mobile.screenshot({ path: path.join(artifacts, 'student-mobile.png'), fullPage: true });
      await mobile.goto(`${baseURL}/admin`, { waitUntil: 'networkidle' });
      await mobile.getByLabel('Admin access key', { exact: true }).fill(token); await mobile.getByRole('button', { name: 'Sign in', exact: true }).click();
      await mobile.getByRole('button', { name: `Review ${title}`, exact: true }).click(); await fit(mobile, 'mobile generated preview');
      await mobile.screenshot({ path: path.join(artifacts, 'admin-mobile-preview.png'), fullPage: true });
      await mobile.getByRole('button', { name: 'Close preview', exact: true }).click();
      await mobile.getByRole('group', { name: 'Admin sections' }).getByRole('button', { name: 'Model settings', exact: true }).click();
      await fit(mobile, 'mobile model settings'); await mobile.screenshot({ path: path.join(artifacts, 'admin-model-mobile.png'), fullPage: true });
    });
    await check('source deletion supports cancellation, errors, and removal of excluded generated evidence', async () => {
      await admin.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
      await admin.getByRole('button', { name: 'Cancel deletion', exact: true }).click();
      assert.ok((await (await admin.request.get(`${baseURL}/api/admin/sources`)).json()).sources.some(source => source.id === draft.id));
      await admin.getByRole('button', { name: 'Delete source', exact: true }).click();
      await admin.route('**/api/admin/sources', async route => {
        if (route.request().method() === 'POST') await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Simulated deletion failure; retry."}' });
        else await route.continue();
      });
      await admin.getByRole('button', { name: 'Confirm delete', exact: true }).click();
      await admin.getByRole('alert').filter({ hasText: 'Simulated deletion failure' }).waitFor();
      assert.ok((await (await admin.request.get(`${baseURL}/api/admin/sources`)).json()).sources.some(source => source.id === draft.id));
      await admin.unroute('**/api/admin/sources');
      const result = await action(admin, 'Confirm delete', '/api/admin/sources');
      assert.equal(result.deletedId, draft.id);
      await admin.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.equal(await admin.getByRole('button', { name: `Review ${title}`, exact: true }).count(), 0);
      const sources = (await (await admin.request.get(`${baseURL}/api/admin/sources`)).json()).sources;
      assert.equal(sources.some(source => source.id === draft.id), false);
      assert.equal(JSON.stringify(sources).includes('METADATA-ONLY-DO-NOT-INDEX'), false);
    });
    await check('deleting a published source removes its indexed passages and persists after refresh', async () => {
      const imported = (await post(admin, '/api/admin/preview', { title: 'Delete published pendulum', text: note })).body.source;
      await post(admin, '/api/admin/sources', { id: imported.id, action: 'publish' });
      const before = await (await admin.request.get(`${baseURL}/api/admin/sources`)).json();
      const search = async () => (await (await fetch('http://127.0.0.1:4319/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: question, collection: 'published' }) })).json()).passages;
      assert.ok((await search()).some(passage => passage.documentId.startsWith(imported.id)));
      assert.equal((await post(student, '/api/admin/sources', { id: imported.id, action: 'delete' })).status, 401);
      await admin.getByRole('button', { name: 'Refresh source collection', exact: true }).click();
      await admin.getByRole('textbox', { name: 'Search knowledge sources' }).fill('Delete published pendulum');
      await admin.getByRole('button', { name: 'Delete Delete published pendulum', exact: true }).click();
      await admin.setViewportSize({ width: 390, height: 844 });
      await fit(admin, 'mobile deletion confirmation');
      await admin.screenshot({ path: path.join(artifacts, 'admin-delete-mobile.png'), fullPage: true });
      const deleted = await action(admin, 'Confirm delete', '/api/admin/sources');
      assert.equal(deleted.deletedId, imported.id);
      assert.equal(deleted.chunkCount, before.chunkCount - imported.chunkCount);
      assert.equal((await search()).some(passage => passage.documentId.startsWith(imported.id)), false);
      await admin.reload({ waitUntil: 'networkidle' });
      assert.equal(await admin.getByRole('button', { name: 'Review Delete published pendulum', exact: true }).count(), 0);
      await admin.setViewportSize({ width: 1440, height: 1000 });
    });
    await check('clearing the admin model disables generation; logout protects settings', async () => {
      await tab(admin, 'Model settings'); await action(admin, 'Clear model connection', '/api/admin/model');
      await student.reload({ waitUntil: 'networkidle' });
      assert.equal(await student.getByRole('button', { name: 'Send question' }).isDisabled(), true);
      assert.match(await student.getByRole('alert').innerText(), /contact your course administrator/);
      await admin.getByRole('button', { name: 'Sign out', exact: true }).click(); await admin.getByLabel('Admin access key', { exact: true }).waitFor();
      assert.equal((await admin.request.get(`${baseURL}/api/admin/model`)).status(), 401);
    });
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(artifacts, 'results.json'), JSON.stringify({ checks, errors, liveGenerationTested: false, providerTransport: 'deterministic fixture', realEmbeddingAndStorage: true }, null, 2));
    console.log(`${checks.length} admin/student checks passed with real vectors and mocked provider transport.`);
  } catch (error) {
    if (admin) await admin.screenshot({ path: path.join(artifacts, 'failure-admin.png'), fullPage: true }).catch(() => {});
    if (student) await student.screenshot({ path: path.join(artifacts, 'failure-student.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
