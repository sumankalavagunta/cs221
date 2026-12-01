const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const directory = path.resolve(__dirname, '../docs/final-package');
  const output = path.resolve(__dirname, '../outputs/final-package');
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1300 }, deviceScaleFactor: 1.5 });
    await page.goto(pathToFileURL(path.join(directory, 'assets/architecture.svg')).href);
    await page.locator('svg').screenshot({ path: path.join(directory, 'assets/architecture.png') });
    const requested = process.argv.slice(2);
    const stems = requested.length ? requested : ['CourseMentor_Final_Report_Workbook', 'CourseMentor_Five_Minute_Demo_Outline', 'CourseMentor_User_Study_Kit', 'CourseMentor_Final_Report_Draft'];
    for (const stem of stems) {
      if (!/^CourseMentor_[A-Za-z_]+$/.test(stem)) throw new Error('Invalid document stem');
      await page.goto(pathToFileURL(path.join(directory, `${stem}.html`)).href);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() => [...document.images].every(img => img.complete && img.naturalWidth));
      const pages = page.locator('.page');
      const count = await pages.count(); const layout=[];
      for (let i=0;i<count;i++) {
        layout.push(await pages.nth(i).evaluate((element, index) => {
          const content=element.querySelector('.content').getBoundingClientRect();
          const footer=element.querySelector('.footer').getBoundingClientRect();
          return { page:index+1, remaining:Math.round(footer.top-content.bottom), overflow:content.bottom>footer.top-10 };
        },i));
        await pages.nth(i).screenshot({ path: path.join(output, `${stem}-${i+1}.png`) });
      }
      const overflow=layout.some(item=>item.overflow);
      if (!overflow) await page.pdf({path:path.join(directory,`${stem}.pdf`),printBackground:true,preferCSSPageSize:true,tagged:true});
      results.push({stem,pages:count,overflow,layout});
    }
    await fs.writeFile(path.join(output,'document-layout.json'),JSON.stringify(results,null,2));
    console.log(JSON.stringify(results));
    if(results.some(item=>item.overflow))process.exitCode=1;
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
