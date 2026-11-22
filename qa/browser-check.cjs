/* Run with the local preview already running: npm run test:browser.
 * The model catalog is stubbed; every tutor answer uses the real local API.
 * Any tutor request carrying a model key is aborted before reaching the server.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright");

const baseURL = process.env.QA_BASE_URL || "http://127.0.0.1:5173";
const artifacts = path.join(__dirname, "..", "outputs", "qa");
const storageKey = "coursementor.workspace.v1";
const astarQuestion = "How is A* different from uniform-cost search?";
const fakeKey = "sk-or-v1-qa-not-a-real-key-do-not-use";
const errors = [];
const checks = [];
let tutorRequests = 0;
let blockedKeyRequests = 0;

async function check(label, action) {
  await action();
  checks.push(label);
  process.stdout.write(`PASS ${label}\n`);
}

async function visible(locator) {
  await locator.waitFor({ state: "visible", timeout: 20000 });
  assert.equal(await locator.isVisible(), true);
}

async function clickNavigation(page, name) {
  const button = page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name, exact: true });
  if (!await button.isVisible()) await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await button.click();
}

async function noOverflow(page, label) {
  // Wait for fonts and a full layout frame, not a timing-dependent arbitrary delay.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(dimensions.document <= dimensions.viewport + 1 && dimensions.body <= dimensions.viewport + 1,
    `${label} horizontal overflow: ${JSON.stringify(dimensions)}`);
}

async function screenshot(page, name) {
  await page.screenshot({ path: path.join(artifacts, `${name}.png`), fullPage: true, animations: "disabled" });
}

async function setupPage(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(`Page error: ${error.message}`));
  page.on("console", message => {
    if (message.type() === "error" && !/\[vite\].*(?:hmr|hot update)|HMR/i.test(message.text())) {
      errors.push(`Console error: ${message.text()}`);
    }
  });
  await page.route("**/api/models", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ models: [{ id: "qa/mock-model", name: "QA catalog fixture" }] }),
  }));
  await page.route("**/api/tutor", async route => {
    tutorRequests += 1;
    const body = route.request().postDataJSON();
    if (body.connection) {
      blockedKeyRequests += 1;
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });
  return page;
}

async function sendQuestion(page, text, followup = false) {
  const previousCount = await page.locator(".message.assistant").count();
  await page.getByRole("textbox", { name: followup ? "Ask a follow-up question" : "Ask a study question", exact: true }).fill(text);
  const answered = page.waitForResponse(response => response.url().endsWith("/api/tutor") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Send question", exact: true }).click();
  const result = await answered;
  assert.equal(result.status(), 200, await result.text());
  await visible(page.locator(".message.assistant").nth(previousCount));
  await page.getByRole("status").filter({ hasText: "Finding a helpful starting point" }).waitFor({ state: "hidden" });
  return result.json();
}

async function main() {
  await fs.mkdir(artifacts, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  let desktop;
  let mobile;
  try {
    const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
    desktop = await setupPage(desktopContext);
    await desktop.goto(baseURL, { waitUntil: "networkidle" });

    await check("desktop welcome and responsive layout", async () => {
      await visible(desktop.getByRole("heading", { name: "Big ideas. Small steps forward." }));
      assert.equal(await desktop.locator(".prompt-card").count(), 4);
      await noOverflow(desktop, "desktop welcome");
      await screenshot(desktop, "desktop-welcome");
    });

    await check("sample A* question returns source-grounded response", async () => {
      const answer = await sendQuestion(desktop, astarQuestion);
      assert.equal(answer.provider, "sample");
      assert.ok(answer.citations.length > 0);
      assert.ok(answer.citations.some(source => source.documentId === "demo-astar"));
      await visible(desktop.getByText("Sample response", { exact: true }));
      assert.ok(await desktop.locator(".citation-list button").count() > 0);
      await noOverflow(desktop, "desktop conversation");
      await screenshot(desktop, "desktop-conversation");
    });

    await check("source citation opens and closes accessible dialog", async () => {
      await desktop.locator(".citation-list button").first().click();
      const dialog = desktop.getByRole("dialog");
      await visible(dialog);
      await visible(dialog.getByText("Original demo notes", { exact: true }));
      await visible(dialog.getByText("Included in retrieval", { exact: true }));
      await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
    });

    await check("response feedback updates and is persisted", async () => {
      const button = desktop.getByRole("button", { name: "Mark response helpful", exact: true }).first();
      await button.click();
      assert.equal(await button.getAttribute("aria-pressed"), "true");
      const saved = await desktop.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
      assert.equal(saved.sessions[0].messages.find(message => message.role === "assistant").feedback, "helpful");
    });

    await check("permitted text upload, paste, library search, exclusion, and source inspection", async () => {
      await clickNavigation(desktop, "Course materials");
      await desktop.getByRole("button", { name: "Add material", exact: true }).click();
      const dialog = desktop.getByRole("dialog", { name: "Add a course material" });
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "qa-permitted-note.txt", mimeType: "text/plain", buffer: Buffer.from("Original QA source for local UI verification."),
      });
      await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("QA permitted search note");
      await dialog.getByRole("textbox", { name: "Topic", exact: true }).fill("Search QA");
      await dialog.getByRole("textbox", { name: "Source text", exact: true }).fill("Original QA source. A search frontier contains states that have been reached but not yet expanded. This local test material is permitted for this prototype.");
      assert.equal(await dialog.getByRole("button", { name: "Add to materials", exact: true }).isDisabled(), true);
      await dialog.getByRole("checkbox", { name: "I have permission to use this material in this workspace." }).check();
      await dialog.getByRole("button", { name: "Add to materials", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await desktop.getByRole("textbox", { name: "Search course materials", exact: true }).fill("QA permitted");
      assert.equal(await desktop.locator(".document-row").count(), 1);
      const included = desktop.getByRole("checkbox", { name: "Include QA permitted search note", exact: true });
      assert.equal(await included.isChecked(), true);
      await included.uncheck();
      assert.equal(await included.isChecked(), false);
      await desktop.locator(".document-name").filter({ hasText: "QA permitted search note" }).click();
      await visible(desktop.getByRole("dialog").getByText("Excluded from retrieval", { exact: true }));
      await desktop.keyboard.press("Escape");
      await desktop.getByRole("dialog").waitFor({ state: "hidden" });
      await desktop.getByRole("textbox", { name: "Search course materials", exact: true }).fill("");
      await noOverflow(desktop, "desktop materials");
      await screenshot(desktop, "desktop-materials");
    });

    await check("conversations, feedback, and material inclusion survive reload", async () => {
      await desktop.reload({ waitUntil: "networkidle" });
      await visible(desktop.locator(".recent-item").filter({ hasText: astarQuestion }));
      await desktop.locator(".recent-item").filter({ hasText: astarQuestion }).click();
      await visible(desktop.locator(".message.assistant"));
      assert.equal(await desktop.getByRole("button", { name: "Mark response helpful", exact: true }).getAttribute("aria-pressed"), "true");
      await clickNavigation(desktop, "Course materials");
      assert.equal(await desktop.getByRole("checkbox", { name: "Include QA permitted search note", exact: true }).isChecked(), false);
    });

    await check("baseline starts a separate session with its own response strategy", async () => {
      await desktop.getByRole("button", { name: "New session", exact: true }).click();
      await desktop.getByRole("combobox", { name: "Tutoring mode", exact: true }).selectOption("baseline");
      const answer = await sendQuestion(desktop, "Help me understand the Bellman equation");
      assert.match(answer.message, /Sample baseline/);
      await visible(desktop.locator(".session-mode").filter({ hasText: "Baseline comparison" }));
      assert.equal(await desktop.locator(".recent-item").count(), 2);
    });

    await check("settings toggles and course metadata persist", async () => {
      await clickNavigation(desktop, "Guidance settings");
      await desktop.getByRole("textbox", { name: "Course name", exact: true }).fill("CS221 QA workspace");
      await desktop.getByRole("textbox", { name: "Staff contact or channel", exact: true }).fill("QA course discussion board");
      await desktop.getByRole("checkbox", { name: "Offer conceptual hints", exact: true }).uncheck();
      await desktop.getByRole("checkbox", { name: "Use original examples", exact: true }).uncheck();
      await desktop.getByRole("checkbox", { name: "Discuss algorithm steps", exact: true }).check();
      await noOverflow(desktop, "desktop settings");
      await screenshot(desktop, "desktop-settings");
      await desktop.reload({ waitUntil: "networkidle" });
      await clickNavigation(desktop, "Guidance settings");
      assert.equal(await desktop.getByRole("textbox", { name: "Course name", exact: true }).inputValue(), "CS221 QA workspace");
      assert.equal(await desktop.getByRole("checkbox", { name: "Offer conceptual hints", exact: true }).isChecked(), false);
      assert.equal(await desktop.getByRole("checkbox", { name: "Use original examples", exact: true }).isChecked(), false);
      assert.equal(await desktop.getByRole("checkbox", { name: "Discuss algorithm steps", exact: true }).isChecked(), true);
    });

    await check("OpenRouter key is session-only and is never sent during this check", async () => {
      await desktop.getByRole("button", { name: "Connect OpenRouter", exact: true }).click();
      const dialog = desktop.getByRole("dialog", { name: "Bring your own model" });
      const secret = dialog.getByLabel("OpenRouter API key", { exact: true });
      assert.equal(await secret.getAttribute("type"), "password");
      await secret.fill(fakeKey);
      await dialog.getByLabel("Model", { exact: true }).fill("qa/mock-model");
      const use = dialog.getByRole("button", { name: "Use key for this session", exact: true });
      assert.equal(await use.isDisabled(), true);
      await dialog.getByRole("checkbox", { name: /I have permission to send my questions/ }).check();
      const before = tutorRequests;
      await use.click();
      await dialog.waitFor({ state: "hidden" });
      await visible(desktop.locator(".mode-badge").filter({ hasText: "session key" }));
      const storage = await desktop.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
      assert.equal(storage.includes(fakeKey), false);
      assert.equal(storage.includes('"apiKey"'), false);
      const download = desktop.waitForEvent("download");
      await desktop.getByRole("button", { name: "Export workspace", exact: true }).click();
      const exported = await download;
      const exportedPath = path.join(artifacts, "qa-workspace-export.json");
      await exported.saveAs(exportedPath);
      const exportedContent = await fs.readFile(exportedPath, "utf8");
      assert.equal(exportedContent.includes(fakeKey), false);
      assert.equal(exportedContent.includes('"apiKey"'), false);
      assert.equal(tutorRequests, before);
      await desktop.reload({ waitUntil: "networkidle" });
      await visible(desktop.locator(".mode-badge").filter({ hasText: "Sample mode" }));
      assert.equal(tutorRequests, before);
      assert.equal(blockedKeyRequests, 0);
    });

    await check("official questions receive a staff draft without sending messages", async () => {
      await desktop.getByRole("button", { name: "New session", exact: true }).click();
      const answer = await sendQuestion(desktop, "When is assignment 2 due?");
      assert.equal(answer.kind, "referral");
      const before = tutorRequests;
      await desktop.getByRole("button", { name: "Prepare a question for staff", exact: true }).click();
      const dialog = desktop.getByRole("dialog", { name: "Take your question to course staff" });
      await visible(dialog.getByText("Nothing is sent automatically.", { exact: true }));
      const draft = dialog.getByRole("textbox", { name: "Editable question for course staff", exact: true });
      assert.match(await draft.inputValue(), /When is assignment 2 due/);
      await draft.fill(`${await draft.inputValue()}\nQA draft only; not sent.`);
      await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
      assert.equal(tutorRequests, before);
    });

    await check("study insights reflect the recorded sessions and feedback", async () => {
      await clickNavigation(desktop, "Study insights");
      await visible(desktop.getByText("100%", { exact: true }));
      assert.equal(await desktop.locator(".insight-session").count(), 3);
      await noOverflow(desktop, "desktop insights");
      await screenshot(desktop, "desktop-insights");
    });

    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, reducedMotion: "reduce" });
    mobile = await setupPage(mobileContext);
    await mobile.goto(baseURL, { waitUntil: "networkidle" });
    await check("390px mobile welcome, navigation, materials, and settings fit", async () => {
      await visible(mobile.getByRole("heading", { name: "Big ideas. Small steps forward." }));
      await visible(mobile.getByRole("button", { name: "Open navigation", exact: true }));
      await noOverflow(mobile, "mobile welcome");
      await screenshot(mobile, "mobile-welcome");
      await clickNavigation(mobile, "Course materials");
      await visible(mobile.getByRole("textbox", { name: "Search course materials", exact: true }));
      await noOverflow(mobile, "mobile materials");
      await screenshot(mobile, "mobile-materials");
      await clickNavigation(mobile, "Guidance settings");
      await noOverflow(mobile, "mobile settings");
      await mobile.getByRole("button", { name: "New session", exact: true }).click();
    });

    await check("mobile question, source dialog, and conversation fit", async () => {
      const answer = await sendQuestion(mobile, astarQuestion);
      assert.equal(answer.provider, "sample");
      await noOverflow(mobile, "mobile conversation");
      await screenshot(mobile, "mobile-conversation");
      await mobile.locator(".citation-list button").first().click();
      await visible(mobile.getByRole("dialog"));
      await noOverflow(mobile, "mobile source dialog");
      await screenshot(mobile, "mobile-source");
      await mobile.getByRole("button", { name: "Close dialog", exact: true }).click();
    });

    assert.equal(blockedKeyRequests, 0, "A fake-key request attempted to reach the tutor API");
    assert.deepEqual(errors, [], "Browser runtime or console errors occurred");
    await fs.writeFile(path.join(artifacts, "report.json"), JSON.stringify({ baseURL, checks, tutorRequests, blockedKeyRequests, errors }, null, 2));
    process.stdout.write(`\n${checks.length} browser checks passed. Screenshots: ${artifacts}\n`);
    await desktopContext.close();
    await mobileContext.close();
  } catch (error) {
    if (desktop) await screenshot(desktop, "failure-desktop").catch(() => {});
    if (mobile) await screenshot(mobile, "failure-mobile").catch(() => {});
    await fs.writeFile(path.join(artifacts, "failure.json"), JSON.stringify({ passedChecks: checks, error: String(error), errors, tutorRequests, blockedKeyRequests }, null, 2));
    throw error;
  } finally {
    await browser.close();
  }
}

main().catch(error => { process.stderr.write(`${error.stack || error}\n`); process.exitCode = 1; });
