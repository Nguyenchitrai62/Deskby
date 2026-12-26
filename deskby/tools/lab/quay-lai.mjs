// Giao việc, rời app, agent trả lời dài, quay lại: phải thấy đúng tin đã giao và vạch phần mới.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { HOME, CLI, sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const CHAT = `Quay lại ${String(Date.now()).slice(-4)}`;
const ui = await open(true);
const { page } = ui;
const seen = (text) => page.evaluate((t) => [...document.querySelectorAll("*")].some((e) => !e.children.length && e.textContent.includes(t) && e.getClientRects().length && (() => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()), text);
const hide = async (hidden) => {
  await page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
};
// Gửi bằng dòng lệnh vào đúng chat đang mở, cho giống giao việc rồi rời đi ngay.
const paseo = (...args) => execFileSync(process.execPath, [CLI, "--home", HOME, ...args], { encoding: "utf8", env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PASEO/i.test(key))) });
const send = async (text) => {
  const chat = JSON.parse(paseo("ls", "--json")).find((a) => (a.name ?? a.title) === CHAT);
  paseo("send", "--no-wait", chat.id, text);
  await sleep(1500);
};
try {
  paseo("run", "--no-wait", "--provider", "gia/default", "--cwd", join(HOME, "..", "du-an", "web-app"), "--title", CHAT, "chào");
  await sleep(2500);
  await page.mouse.click(34, 36);
  await sleep(1000);
  await ui.click(CHAT);
  await sleep(2500);
  await ui.shot("q-0-chat");
  await send("Viết báo cáo dài về tốc độ train");
  await ui.shot("q-1-vua-giao");
  await hide(true);
  await sleep(12500);
  await hide(false);
  await sleep(2500);
  await ui.shot("q-2-quay-lai");
  console.log("thấy tin đã giao:", await seen("Viết báo cáo dài"), "| thấy vạch phần mới:", await seen("Mới từ lúc bạn rời đi"), "| bị kéo xuống cuối:", await seen("Phần 30"));
  if (await ui.click("Xuống cuối")) { await sleep(800); console.log("xuống cuối:", await seen("Phần 30")); }
  await ui.shot("q-3-cuoi");
  if (await ui.click("Lên tin mình đã giao")) { await sleep(800); console.log("lên lại tin đã giao:", await seen("Viết báo cáo dài")); }
  await page.reload();
  await sleep(6000);
  await ui.shot("q-4-mo-lai-app");
} finally { await ui.close(); }
