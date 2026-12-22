import { chromium } from "playwright";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  await page.goto("https://fizzo.org/main/writer/chapter", { waitUntil: 'domcontentloaded', timeout: 30000 });
  console.log(page.url());
  await browser.close();
})();
