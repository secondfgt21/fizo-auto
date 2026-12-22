import { chromium } from "playwright";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  await page.goto("https://fizzo.org/main/writer/chapter", { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(2000);
  console.log(await page.title());
  console.log(page.url());
  await page.screenshot({ path: 'test.png' });
  await browser.close();
})();
