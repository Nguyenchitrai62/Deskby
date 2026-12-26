// Kiểm những chỗ bản Paseo riêng đã sửa: tiếng Việt, tạo chat gọn, quay lại từ cài đặt về thẳng chat.
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const ui = await open(true);
const menu = async () => { await ui.page.mouse.click(34, 36); await sleep(1000); };
const path = () => ui.page.url().replace(/^.*:8099/, "");
try {
  await ui.page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (!key.includes("settings")) continue;
      try { const v = JSON.parse(localStorage.getItem(key)); if (v && typeof v === "object" && !Array.isArray(v)) console.log(key, Object.keys(v).slice(0, 12).join()); } catch { /* không phải JSON */ }
    }
  });
  const key = await ui.page.evaluate(() => Object.keys(localStorage).find((k) => /app-settings/.test(k)) ?? "@paseo:app-settings");
  await ui.page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? "{}"), language: "vi" })), key);
  await ui.page.reload();
  await sleep(3500);
  await menu();
  await ui.shot("r-1-menu");
  await ui.click("Vì sao fp16 bị tràn số");
  await sleep(1500);
  await ui.shot("r-2-chat");
  const chat = path();
  await menu();
  if (!(await ui.click("Cài đặt"))) await ui.click("Settings");
  await sleep(1200);
  await ui.shot("r-3-cai-dat");
  console.log("cài đặt:", path());
  if (!(await ui.click("Quay lại"))) await ui.click("Back");
  await sleep(1200);
  await ui.shot("r-4-quay-lai");
  console.log("quay lại đúng chat:", path() === chat, path());
  await menu();
  if (!(await ui.click("Chat mới"))) await ui.click("New workspace");
  await sleep(1500);
  await ui.shot("r-5-tao-chat");
  if (!(await ui.click("Tuỳ chọn"))) await ui.click("Options");
  await sleep(500);
  await ui.shot("r-6-tuy-chon");
} finally { await ui.close(); }
