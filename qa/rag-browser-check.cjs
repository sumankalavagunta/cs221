/* Requires npm run demo. Uses real local embeddings; never sends an API key. */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright");
const baseURL = process.env.QA_BASE_URL || "http://127.0.0.1:5173";
const artifacts = path.join(__dirname, "..", "outputs", "rag-qa");
const question = "Why would the vehicle first travel away from the flag instead of heading straight toward it?";
const checks = [];
const errors = [];

async function check(label, run) { await run(); checks.push(label); console.log(`PASS ${label}`); }
async function fit(page, label) {
  const width = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
  assert.ok(width.document <= width.viewport + 1, `${label}: horizontal overflow ${JSON.stringify(width)}`);
}
async function send(page, text) {
  const previous = await page.locator(".message.assistant").count();
  await page.getByRole("textbox", { name: /Ask a (?:study|follow-up) question/ }).fill(text);
  const received = page.waitForResponse(response => response.url().endsWith("/api/tutor") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Send question", exact: true }).click();
  const response = await received;
  assert.equal(response.status(), 200);
  const body = await response.json();
  await page.locator(".message.assistant").nth(previous).waitFor();
  await page.getByRole("button", { name: "Send question", exact: true }).waitFor();
  return { body, request: response.request().postDataJSON() };
}
async function setup(browser, viewport) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/models", route => route.fulfill({ status: 200, contentType: "application/json", body: '{"models":[]}' }));
  await page.route("**/api/tutor", route => {
    if (route.request().postDataJSON().connection) throw new Error("Browser QA must not send model credentials");
    return route.continue();
  });
  await page.goto(baseURL, { waitUntil: "networkidle" });
  return page;
}

async function main() {
  await fs.mkdir(artifacts, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  let page;
  try {
    page = await setup(browser, { width: 1440, height: 1000 });
    await check("real local model and seed status reach the UI", async () => {
      const health = await (await page.request.get(`${baseURL}/api/rag`)).json();
      assert.equal(health.status, "ready");
      assert.equal(health.dimensions, 384);
      assert.equal(health.chunkCount, 19);
      await page.getByRole("button", { name: "Try MountainCar RAG" }).click();
      await page.getByText("Local embeddings ready", { exact: true }).waitFor();
      await fit(page, "desktop setup");
    });
    await check("semantic paraphrase returns real evidence and honestly labels sample generation", async () => {
      const { body } = await send(page, question);
      assert.equal(body.retrieval.method, "semantic");
      assert.equal(body.retrieval.status, "ready");
      assert.equal(body.retrieval.dimensions, 384);
      assert.equal(body.retrieval.candidates[0].documentId, "gym-momentum-explanation");
      assert.equal(body.provider, "sample");
      await page.locator(".retrieval-evidence").waitFor();
      await fit(page, "desktop answer");
      await page.screenshot({ path: path.join(artifacts, "desktop-semantic.png"), fullPage: true });
    });
    await check("retrieved summary opens with its original-source link", async () => {
      await page.locator(".retrieval-matches button").first().click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      const link = dialog.getByRole("link", { name: "Open original source" });
      assert.match(await link.getAttribute("href"), /gymnasium.farama.org/);
      await dialog.getByRole("button", { name: "Back to conversation" }).click();
    });
    await check("level selection and confusion strategy are sent and recorded", async () => {
      await page.getByRole("combobox", { name: "Explanation level" }).selectOption("advanced");
      const { body, request } = await send(page, "I'm still confused. Can you explain it more simply?");
      assert.equal(request.learnerLevel, "advanced");
      assert.equal(body.teaching.strategy, "check_understanding");
      assert.equal(body.retrieval.status, "ready");
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await page.getByRole("combobox", { name: "Knowledge source" }).inputValue(), "mountaincar-semantic");
      assert.equal(await page.getByRole("combobox", { name: "Explanation level" }).inputValue(), "advanced");
    });
    await check("same-corpus keyword comparison exposes a paraphrase retrieval miss", async () => {
      await page.getByRole("combobox", { name: "Knowledge source" }).selectOption("mountaincar-keyword");
      const { body } = await send(page, question);
      assert.equal(body.retrieval.method, "lexical");
      assert.equal(body.retrieval.corpusId, "cs221-mountaincar-v1");
      assert.equal(body.retrieval.status, "no_match");
      await page.screenshot({ path: path.join(artifacts, "desktop-keyword.png"), fullPage: true });
    });
    await check("homework solutions are bounded and official policy goes to staff", async () => {
      await page.getByRole("combobox", { name: "Knowledge source" }).selectOption("mountaincar-semantic");
      const restricted = (await send(page, "Write the complete submission.py solution for my Mountain Car homework.")).body;
      assert.equal(restricted.kind, "clarification");
      assert.equal(restricted.retrieval, undefined);
      const policy = (await send(page, "Can I use ChatGPT to solve the Mountain Car assignment?")).body;
      assert.equal(policy.kind, "referral");
      assert.equal(policy.teaching.strategy, "refer");
    });
    await check("unrelated questions receive no fabricated course evidence", async () => {
      await page.getByRole("combobox", { name: "Knowledge source" }).selectOption("mountaincar-keyword");
      await page.getByRole("combobox", { name: "Knowledge source" }).selectOption("mountaincar-semantic");
      const { body } = await send(page, "What are the ingredients for a chocolate birthday cake?");
      assert.equal(body.retrieval.status, "no_match");
      assert.equal(body.kind, "clarification");
      assert.deepEqual(body.citations, []);
    });
    await check("390px mobile semantic setup, answer, source dialog and seed collection fit", async () => {
      const mobile = await setup(browser, { width: 390, height: 844 });
      await mobile.getByRole("button", { name: "Try MountainCar RAG" }).click();
      await fit(mobile, "mobile setup");
      const { body } = await send(mobile, question);
      assert.equal(body.retrieval.status, "ready");
      await fit(mobile, "mobile answer");
      await mobile.locator(".retrieval-matches button").first().click();
      await mobile.getByRole("dialog").waitFor();
      await fit(mobile, "mobile source dialog");
      await mobile.screenshot({ path: path.join(artifacts, "mobile-source.png"), fullPage: true });
      await mobile.getByRole("dialog").getByRole("button", { name: "Back to conversation" }).click();
      await mobile.getByRole("button", { name: "MountainCar source collection", exact: true }).click();
      assert.equal(await mobile.locator(".corpus-sources article").count(), 19);
      await fit(mobile, "mobile corpus");
      await mobile.getByRole("button", { name: "Close dialog" }).click();
      await mobile.screenshot({ path: path.join(artifacts, "mobile-semantic.png"), fullPage: true });
    });
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(artifacts, "results.json"), JSON.stringify({ checks, errors, liveGenerationTested: false }, null, 2));
    console.log(`${checks.length} Mountain Car browser checks passed. Live generation was not tested.`);
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(artifacts, "failure.png"), fullPage: true }).catch(() => {});
    throw error;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
