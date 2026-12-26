// Chụp app với từng cảnh: LAB_LANG=en node tools/lab/giao-dien.mjs <doc|ngang> <cảnh> [cảnh...] → dt-gd-<cảnh>-<n>.png hoặc mt-...
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const [frame, ...scenes] = process.argv.slice(2), mobile = frame === "doc", ui = await open(mobile), { page } = ui;
const press = async (id, wait = 1300) => { const e = await page.$(`[data-testid="${id}"]`); if (!e) return console.log("không thấy", id); await e.click().catch(() => page.evaluate((i) => [...document.querySelectorAll(`[data-testid="${i}"]`)].at(-1).click(), id)); await sleep(wait); };
try {
  for (const id of scenes) {
    await page.evaluate((theme) => { const k = "@paseo:app-settings"; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? "{}"), theme })); }, id);
    await page.goto("http://127.0.0.1:8099/"); await sleep(1500); await ui.shot(`gd-${id}-0`);
    await sleep(3500); await ui.shot(`gd-${id}-1`);
    if (mobile) {
      await page.click('[data-testid="office-recent"] [role=button]').catch(() => {}); await sleep(2500); await ui.shot(`gd-${id}-2`);
      await press("office-tab-projects"); await ui.shot(`gd-${id}-3`);
      await press("menu-button"); await ui.shot(`gd-${id}-4`);
    } else { await ui.click("Nút đăng nhập bị lệch"); await sleep(2000); await ui.shot(`gd-${id}-2`); }
  }
} finally { await ui.close(); }
