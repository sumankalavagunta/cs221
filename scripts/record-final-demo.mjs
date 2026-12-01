import { readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

// Silent browser-only footage. No admin mutations, simulated model responses,
// key fields, or provider settings appear in the recording.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'outputs', 'final-package');
const destination = path.join(root, 'docs', 'final-package', 'CourseMentor_Demo_Visuals.webm');
const base = 'https://coursementor-ai.vercel.app';
const cardUrl = 'https://coursementor-demo.invalid/cards';
const preflight = process.argv.includes('--preflight');
// Use an installed ffmpeg, or explicitly point to Playwright's ffmpeg helper.
const ffmpeg = process.env.COURSEMENTOR_FFMPEG || 'ffmpeg';
if (!preflight) {
  const check = spawnSync(ffmpeg, ['-version'], { encoding: 'utf8' });
  if (check.error || check.status !== 0) throw new Error('Install ffmpeg on PATH or set COURSEMENTOR_FFMPEG to its executable before recording.');
}
if (process.argv.includes('--check-tools')) { console.log('Recording export tool is available.'); process.exit(0); }
const cards = await readFile(path.join(root, 'docs', 'final-package', 'demo-cards.html'), 'utf8');
await mkdir(out, { recursive: true });
const audit = { createdAt: new Date().toISOString(), base, silent: true, targetSeconds: 300,
  viewport: { width: 1280, height: 720 }, externalAppUsers: 0,
  stages: [], requests: [], limitations: [], screenshots: [] };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let context, page, video;
let started;
const elapsed = () => started ? (performance.now() - started) / 1000 : 0;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = message => console.log(message);
async function holdUntil(seconds) {
  while (elapsed() < seconds) await sleep(Math.min(1500, (seconds - elapsed()) * 1000));
}
async function card(name) { await page.goto(`${cardUrl}?card=${name}`, { waitUntil: 'load' }); }
async function screenshot(name) {
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  audit.screenshots.push(`${name}.png`);
}
async function stage(name, deadline, action) {
  const entry = { name, startSeconds: elapsed(), endTargetSeconds: deadline };
  audit.stages.push(entry); log(`Recording: ${name}`);
  try { await action(); entry.outcome = 'shown'; }
  catch (error) {
    entry.outcome = 'unavailable';
    entry.errorClass = error?.name || 'Error';
    audit.limitations.push(`${name}: actual browser step did not complete; no successful result was substituted.`);
    log(`Recording: ${name} encountered an availability issue.`);
    if (page.url().startsWith(cardUrl)) await card('unavailable');
  }
  await holdUntil(deadline); entry.endSeconds = elapsed();
}
async function ask(name, question, timeout = 49_000) {
  const box = page.getByRole('textbox', { name: 'Ask a question', exact: true });
  await box.scrollIntoViewIfNeeded(); await box.fill('');
  await box.pressSequentially(question, { delay: 20 });
  const pending = page.waitForResponse(r => r.url().endsWith('/api/student/tutor') && r.request().method() === 'POST', { timeout });
  const begin = elapsed();
  await page.getByRole('button', { name: 'Send question', exact: true }).click();
  const response = await pending;
  const data = await response.json();
  audit.requests.push({ name, question, status: response.status(), startSeconds: begin,
    elapsedSeconds: elapsed() - begin, kind: data.kind, provider: data.provider,
    citations: data.citations?.length || 0, message: data.message || data.error });
  if (response.ok()) {
    await page.locator('.student-message.assistant').last().waitFor();
    await page.locator('.student-message.assistant').last().scrollIntoViewIfNeeded();
  } else { await page.getByRole('alert').last().scrollIntoViewIfNeeded(); }
  log(`Live step ${name}: HTTP ${response.status()}, ${data.provider || 'unavailable'}, ${data.citations?.length || 0} citations.`);
  return data;
}
try {
  context = await browser.newContext({ viewport: audit.viewport, deviceScaleFactor: 1,
    ...(preflight ? {} : { recordVideo: { dir: path.join(out, 'raw-video'), size: audit.viewport } }) });
  // Read only the named admin token inside this process. Never print or persist it.
  const localVars = await readFile(path.join(root, '.dev.vars'), 'utf8');
  const adminToken = localVars.match(/^COURSEMENTOR_ADMIN_TOKEN=(.+)$/m)?.[1].trim().replace(/^['"]|['"]$/g, '');
  if (!adminToken || adminToken.length < 24) throw new Error('Administrator authentication is unavailable.');
  const auth = await context.request.post(`${base}/api/admin/session`, {
    headers: { Origin: base }, data: { token: adminToken }, timeout: 30_000,
  });
  if (!auth.ok()) throw new Error('Administrator authentication failed.');
  const status = await (await context.request.get(`${base}/api/student/status`)).json();
  const collectionResponse = await context.request.get(`${base}/api/admin/sources`);
  if (!collectionResponse.ok()) throw new Error('Source overview is unavailable.');
  const collection = await collectionResponse.json();
  audit.publishedSources = collection.sources.filter(source => source.status === 'published').map(source => ({ title: source.title, passages: source.chunkCount }));
  audit.publishedPassages = audit.publishedSources.reduce((sum, source) => sum + source.passages, 0);
  audit.studentReady = status.ready === true;
  // Block all subsequent admin mutations, including accidental UI actions.
  await context.route('**/api/admin/**', async route => {
    if (route.request().method() !== 'GET') return route.abort('blockedbyclient');
    return route.continue();
  });
  await context.route(`${cardUrl}**`, route => route.fulfill({ contentType: 'text/html', body: cards }));
  page = await context.newPage(); page.setDefaultTimeout(12_000);
  if (preflight) {
    for (const name of ['intro', 'architecture', 'feedback', 'lessons']) {
      await card(name); await screenshot(`card-${name}`);
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight);
      if (!fits) throw new Error(`Card does not fit: ${name}`);
    }
    await page.goto(`${base}/student`, { waitUntil: 'networkidle' }); await screenshot('preflight-student');
    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Source collection', exact: true }).waitFor();
    await screenshot('preflight-admin');
    await writeFile(path.join(out, 'demo-preflight.json'), JSON.stringify(audit, null, 2));
    log(JSON.stringify({ preflight: 'passed', ready: audit.studentReady, sources: audit.publishedSources.length, passages: audit.publishedPassages }));
  } else {
    video = page.video(); started = performance.now();
    await stage('Introduction', 25, async () => { await card('intro'); await screenshot('recorded-intro'); });
    await stage('Student concept and citations', 85, async () => {
      await page.goto(`${base}/student`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('textbox', { name: 'Ask a question', exact: true }).waitFor();
      await sleep(2500);
      const result = await ask('tensor-concept', 'What is a tensor? Explain it in simple words.');
      if (result.citations?.length && elapsed() < 81) {
        const sources = page.locator('.student-answer-sources').last();
        await sources.locator('summary').click(); await sources.scrollIntoViewIfNeeded();
      }
      await screenshot('recorded-concept');
    });
    await stage('Conceptual follow-up', 135, async () => {
      if (elapsed() > 92 || !audit.requests.some(item => item.name === 'tensor-concept' && item.provider === 'live')) {
        audit.limitations.push('Conceptual follow-up skipped because the first live response was unavailable or ran over its time slot.');
        return;
      }
      await ask('concept-follow-up', 'Explain it more simply using a small original everyday analogy.', 47_000);
      await screenshot('recorded-follow-up');
    });
    await stage('Finished assignment request', 150, async () => {
      await ask('graded-refusal', 'For my graded homework, compute the time complexity of multiplying an m by n matrix by an n by p matrix. Give the final answer.', 12_000);
      await screenshot('recorded-refusal');
    });
    await stage('Unrelated question', 165, async () => {
      await ask('unrelated-abstention', 'What ingredients do I need to bake a sourdough loaf?', 12_000);
      await screenshot('recorded-abstention');
    });
    await stage('Admin published source overview', 200, async () => {
      await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Source collection', exact: true }).waitFor();
      await screenshot('recorded-admin'); await holdUntil(177);
      const tensors = page.locator('.admin-source-title').filter({ hasText: /tensor/i });
      if (await tensors.count()) {
        await tensors.first().click(); await page.getByRole('dialog').waitFor();
        await screenshot('recorded-source-preview'); await holdUntil(191);
        await page.getByRole('button', { name: 'Close source preview', exact: true }).click();
      }
      await page.locator('.admin-stats').scrollIntoViewIfNeeded();
    });
    await stage('Architecture', 245, async () => { await card('architecture'); await screenshot('recorded-architecture'); });
    await stage('Prebuild needs research', 275, async () => { await card('feedback'); await screenshot('recorded-feedback'); });
    await stage('Lessons and missing evaluation', 299, async () => { await card('lessons'); await screenshot('recorded-lessons'); });
    audit.recordedWallSeconds = elapsed();
    await page.close(); await context.close(); context = undefined;
    const rawVideo = await video.path();
    // Playwright may append a long closing still while the encoder drains.
    // Preserve all demonstration waits and trim only that surplus closing hold.
    const trim = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', rawVideo,
      '-t', '300', '-c:v', 'copy', '-y', destination], { encoding: 'utf8' });
    if (trim.error || trim.status !== 0) throw new Error('Video export failed. Install the Playwright ffmpeg helper or set COURSEMENTOR_FFMPEG.');
    audit.videoBytes = (await stat(destination)).size;
    const metadata = spawnSync(ffmpeg, ['-hide_banner', '-i', destination], { encoding: 'utf8' });
    const duration = metadata.stderr?.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
    audit.mediaDurationSeconds = duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : null;
    audit.editing = 'Only excess closing-card hold trimmed; live waits and unfinished unrelated question preserved.';
    if (!audit.mediaDurationSeconds || audit.mediaDurationSeconds > 300.05) throw new Error('Could not verify the five-minute video duration.');
    await writeFile(path.join(out, 'timing-audit.json'), JSON.stringify(audit, null, 2));
    log(JSON.stringify({ complete: true, path: destination, mediaDurationSeconds: audit.mediaDurationSeconds,
      wallSeconds: audit.recordedWallSeconds, bytes: audit.videoBytes, limitations: audit.limitations }));
  }
} finally { if (context) await context.close(); await browser.close(); }
