// Render the authored HTML; fail if any report page overflows its footer.
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function main() {
  const root = path.join(__dirname, '..');
  const directory = path.join(root, 'docs', 'progress-report');
  const output = path.join(root, 'outputs', 'progress-report');
  const stem = 'CourseMentor_CS221_Progress_Report_Draft';
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1300 }, deviceScaleFactor: 1.5 });
    await page.goto(pathToFileURL(path.join(directory, 'assets', 'workflow.svg')).href);
    await page.locator('svg').screenshot({ path: path.join(directory, 'assets', 'workflow.png') });
    await page.goto(pathToFileURL(path.join(directory, `${stem}.html`)).href);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every(img => img.complete && img.naturalWidth));
    const pages = page.locator('.page');
    const count = await pages.count();
    const layout = [];
    for (let i = 0; i < count; i++) {
      const measure = await pages.nth(i).evaluate(element => {
        const content = element.querySelector('.content').getBoundingClientRect();
        const footer = element.querySelector('.footer').getBoundingClientRect();
        return { contentHeight: Math.round(content.height), remaining: Math.round(footer.top - content.bottom), overflow: content.bottom > footer.top - 10 };
      });
      layout.push({ page: i + 1, ...measure });
      await pages.nth(i).screenshot({ path: path.join(output, `page-${i + 1}.png`) });
    }
    if (layout.some(x => x.overflow)) throw new Error(`Page overflow: ${JSON.stringify(layout)}`);
    const target = path.join(directory, `${stem}.pdf`);
    await page.pdf({ path: target, printBackground: true, preferCSSPageSize: true, tagged: true });
    const pdf = await fs.readFile(target);
    const pdfPages = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
    if (pdfPages !== 5 || count !== 5) throw new Error(`Expected four body pages + appendix; found ${pdfPages}`);
    const result = { pdf: target, bodyPages: 4, appendixPages: 1, bytes: pdf.length, layout };
    await fs.writeFile(path.join(output, 'layout-results.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
