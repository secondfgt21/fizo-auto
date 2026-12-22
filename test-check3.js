import { chromium } from "playwright";
import fs from "fs";

const cookies = [{"domain":".fizzo.org","expirationDate":1788570068.116626,"hostOnly":false,"httpOnly":false,"name":"passport_csrf_token","path":"/","sameSite":"no_restriction","secure":true,"session":false,"storeId":"0","value":"608c8c2b9d1dc95ceff0c1a54bed9dc0"},{"domain":".fizzo.org","expirationDate":1788570068.116694,"hostOnly":false,"httpOnly":false,"name":"passport_csrf_token_default","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"608c8c2b9d1dc95ceff0c1a54bed9dc0"},{"domain":".fizzo.org","expirationDate":1788570410.734857,"hostOnly":false,"httpOnly":true,"name":"has_biz_token","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"false"},{"domain":".fizzo.org","expirationDate":1814922410.7353,"hostOnly":false,"httpOnly":true,"name":"store-idc","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"mya"},{"domain":".fizzo.org","expirationDate":1814922410.735397,"hostOnly":false,"httpOnly":true,"name":"store-country-code","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"id"},{"domain":".fizzo.org","expirationDate":1814922410.735492,"hostOnly":false,"httpOnly":true,"name":"store-country-code-src","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"uid"},{"domain":".fizzo.org","expirationDate":1814490410.733853,"hostOnly":false,"httpOnly":true,"name":"sid_guard","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"89127aa7af6aaa70a0edba45b626b20e%7C1783386411%7C5184000%7CSat%2C+05-Sep-2026+01%3A06%3A51+GMT"},{"domain":".fizzo.org","expirationDate":1788570410.734144,"hostOnly":false,"httpOnly":true,"name":"uid_tt","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"e4c3b66690c10ab3dc50ed71453e7ca732193a36da8ea0d90e230c3a5981ea0f"},{"domain":".fizzo.org","expirationDate":1788570410.734269,"hostOnly":false,"httpOnly":true,"name":"uid_tt_ss","path":"/","sameSite":"no_restriction","secure":true,"session":false,"storeId":"0","value":"e4c3b66690c10ab3dc50ed71453e7ca732193a36da8ea0d90e230c3a5981ea0f"},{"domain":".fizzo.org","expirationDate":1788570410.734541,"hostOnly":false,"httpOnly":true,"name":"sid_tt","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"89127aa7af6aaa70a0edba45b626b20e"},{"domain":".fizzo.org","expirationDate":1788570410.734649,"hostOnly":false,"httpOnly":true,"name":"sessionid","path":"/","sameSite":"unspecified","secure":false,"session":false,"storeId":"0","value":"89127aa7af6aaa70a0edba45b626b20e"},{"domain":".fizzo.org","expirationDate":1788570410.734753,"hostOnly":false,"httpOnly":true,"name":"sessionid_ss","path":"/","sameSite":"no_restriction","secure":true,"session":false,"storeId":"0","value":"89127aa7af6aaa70a0edba45b626b20e"},{"domain":".fizzo.org","expirationDate":1788570410.734948,"hostOnly":false,"httpOnly":true,"name":"sid_ucp_v1","path":"/","sameSite":"unspecified","secure":true,"session":false,"storeId":"0","value":"1.0.0-KGUwYjg3M2I5NTdlMjgxNDAwOTg4MGY4MmE1MGQwMTNiNDY2NjA2NGIKGAiBiKSYtuDDmGoQq6Kx0gYYuSU4AUDqBxADGgNteWIiIDg5MTI3YWE3YWY2YWFhNzBhMGVkYmE0NWI2MjZiMjBl"},{"domain":".fizzo.org","expirationDate":1788570410.73506,"hostOnly":false,"httpOnly":true,"name":"ssid_ucp_v1","path":"/","sameSite":"no_restriction","secure":true,"session":false,"storeId":"0","value":"1.0.0-KGUwYjg3M2I5NTdlMjgxNDAwOTg4MGY4MmE1MGQwMTNiNDY2NjA2NGIKGAiBiKSYtuDDmGoQq6Kx0gYYuSU4AUDqBxADGgNteWIiIDg5MTI3YWE3YWY2YWFhNzBhMGVkYmE0NWI2MjZiMjBl"},{"domain":"fizzo.org","hostOnly":true,"httpOnly":false,"name":"s_v_web_id","path":"/","sameSite":"unspecified","secure":false,"session":true,"storeId":"0","value":"verify_mractfkr_vGpACOmP_MHO1_4IQe_9gZD_Ddd1gK0HMpcm"}];

const mappedCookies = cookies.map(c => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path || "/",
    expires: c.expires || c.expirationDate || Math.floor(Date.now() / 1000) + 31536000,
    httpOnly: c.httpOnly || false,
    secure: c.secure || false,
    sameSite: (c.sameSite === "no_restriction" || c.sameSite === "None") ? "None" : (c.sameSite === "lax" || c.sameSite === "Lax" ? "Lax" : "Strict")
}));

const storageState = { cookies: mappedCookies, origins: [] };

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  await page.goto("https://fizzo.org/main/writer/chapter", { waitUntil: 'domcontentloaded', timeout: 30000 });
  console.log(page.url());
  await browser.close();
})();
