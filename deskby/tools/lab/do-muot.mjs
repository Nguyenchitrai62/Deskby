// Đo độ mượt trên máy giả lập chậm: node tools/lab/do-muot.mjs [số lần chậm, mặc định 6]
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const slow = Number(process.argv[2] ?? 6);
const ui = await open(true);
const { page } = ui;
await page.evaluate(() => { window.dai = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.dai.push(e.duration); }).observe({ entryTypes: ["longtask"] }); });
await page.emulateCPUThrottling(slow);
const onScreen = (t) => page.evaluate((text) => [...document.querySelectorAll("textarea")].some((e) => { const r = e.getBoundingClientRect(); return e.placeholder.includes(text) && r.width > 0 && e === document.elementFromPoint(r.x + 5, r.y + 5); }) || [...document.querySelectorAll("*")].some((e) => { if (e.children.length || !e.textContent.includes(text)) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.x >= 0 && r.x < innerWidth && r.y >= 0 && r.y < innerHeight && !!document.elementFromPoint(r.x + 2, r.y + r.height / 2) && (e === document.elementFromPoint(r.x + 2, r.y + r.height / 2) || e.contains(document.elementFromPoint(r.x + 2, r.y + r.height / 2)) || document.elementFromPoint(r.x + 2, r.y + r.height / 2).contains(e)); }), t);
async function time(name, act, done) {
  await page.evaluate(() => { window.dai = []; });
  const t0 = Date.now();
  await act();
  while (!(await onScreen(done)) && Date.now() - t0 < 5000) await sleep(16);
  const ms = Date.now() - t0;
  await sleep(700);
  const long = await page.evaluate(() => window.dai);
  console.log(`${name}: ${ms} ms, khựng lâu nhất ${Math.round(Math.max(0, ...long))} ms, tổng khựng ${Math.round(long.reduce((a, b) => a + b, 0))} ms`);
}
const tapText = async (t) => { const at = await page.evaluate((text) => { const e = [...document.querySelectorAll("*")].filter((x) => !x.children.length && x.textContent === text).find((x) => { const r = x.getBoundingClientRect(); return r.width && r.x >= 0 && r.x < innerWidth && r.y > 0 && r.y < innerHeight; }); const r = e?.getBoundingClientRect(); return r && [r.x + 10, r.y + r.height / 2]; }, t); if (at) await page.mouse.click(...at); else console.log("không thấy", t); };
const tapRow = async (t) => { const at = await page.evaluate((text) => { const e = [...document.querySelectorAll('[role=button],button')].find((x) => x.getAttribute("aria-label") === text); e?.scrollIntoView({ block: "center" }); const r = e?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; }, t); if (at) await page.mouse.click(...at); else console.log("không thấy", t); };
const corner = () => page.mouse.click(34, 36);
const menu = async () => { for (let i = 0; i < 4 && !(await onScreen("Tiện ích")); i++) { await corner(); await sleep(1200); } };
const LONG = "Kiểm tra log train đêm qua";
try {
  await menu();
  await tapText("Đang chạy");
  for (let round = 1; round <= 2; round++) {
    console.log(`-- lượt ${round}`);
    await menu();
    await page.evaluate((t) => [...document.querySelectorAll("*")].find((e) => !e.children.length && e.textContent === t)?.scrollIntoView({ block: "center" }), LONG);
    await sleep(500);
    await time("vào chat dài", () => tapRow(LONG), "Nhắn cho agent");
    await menu();
    await time("mở Có gì mới", () => tapText("Có gì mới"), "Cần bạn");
    await menu();
    await time("mở Deskby", () => tapText("Deskby"), "Phòng");
    await menu();
    await time("mở Lịch", () => tapText("Lịch"), "lịch đang bật");
  }
} finally { await ui.close(); }
