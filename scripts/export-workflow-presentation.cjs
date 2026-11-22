const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function main() {
  const root = path.join(__dirname, '..');
  const directory = path.join(root, 'docs', 'presentation');
  const screenshots = path.join(root, 'outputs', 'workflow-presentation');
  await fs.mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1660, height: 960 }, deviceScaleFactor: 1 });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.join(directory, 'CourseMentor_Workflows.html')).href);
    await page.evaluate(() => document.fonts.ready);
    const slides = page.locator('.slide');
    const count = await slides.count();
    await page.locator('.toolbar').evaluate(element => element.style.visibility = 'hidden');
    const layoutIssues = [];
    for (let index = 0; index < count; index++) {
      const issues = await slides.nth(index).evaluate(slide => {
        const boundary = slide.getBoundingClientRect();
        const footer = slide.querySelector('.footer').getBoundingClientRect();
        return Array.from(slide.querySelectorAll('h1,h2,h3,p,li,.card,.note-panel,.exception-row,.demo-grid,.team,.stage-tag')).flatMap(element => {
          const rect = element.getBoundingClientRect();
          return rect.right > boundary.right - 30 || rect.left < boundary.left || rect.bottom > footer.top - 6
            ? [{ element: element.tagName, text: element.textContent.slice(0, 90), bottom: rect.bottom-boundary.top, footer: footer.top-boundary.top }] : [];
        });
      });
      if (issues.length) layoutIssues.push({slide: index + 1, issues});
      await slides.nth(index).screenshot({ path: path.join(screenshots, `slide-${index + 1}.png`) });
    }
    if (layoutIssues.length) throw new Error(`Slides overflow: ${JSON.stringify(layoutIssues)}`);
    await page.locator('.toolbar').evaluate(element => element.style.visibility = 'visible');
    await page.getByRole('button', { name: 'Previous slide', exact: true }).click();
    await page.waitForFunction(total => document.getElementById('counter').textContent === `${Math.max(1, total - 1)} / ${total}`, count);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(total => document.getElementById('counter').textContent === `${total} / ${total}`, count);
    await page.getByRole('button', { name: 'Speaker notes' }).click();
    if (!await page.locator('body').evaluate(body => body.classList.contains('show-notes'))) throw new Error('Speaker notes control failed');
    await page.getByRole('button', { name: 'Speaker notes' }).click();
    if (errors.length) throw new Error(errors.join('\n'));
    const pdfPath = path.join(directory, 'CourseMentor_Workflows.pdf');
    await page.pdf({ path: pdfPath, printBackground: true, preferCSSPageSize: true, tagged: true });
    const pdf = await fs.readFile(pdfPath);
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
    if (pages !== count) throw new Error(`Expected ${count} PDF pages, found ${pages}`);
    const notes = await page.locator('.notes').allTextContents();
    await fs.writeFile(path.join(directory, 'CourseMentor_Speaker_Notes.txt'), 'CourseMentor AI — workflow presentation notes\nPrepared for project discussion; adapt the wording to your delivery.\n\n' + notes.join('\n\n') + '\n');
    console.log(JSON.stringify({ pdf: pdfPath, slides: count, pages, bytes: pdf.length, layoutChecks: 'passed', browserErrors: errors }));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
