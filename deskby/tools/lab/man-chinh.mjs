// Chụp các màn chính của app Office ở khổ điện thoại: LAB_LANG=en node tools/lab/man-binh.mjs [tiền tố ảnh]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LAB, sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const prefix = process.argv[2] ?? "c", ui = await open(true), { page } = ui;
const path = () => decodeURIComponent(page.url().replace(/^.*:8099/, ""));
const tabs = () => page.evaluate(() => [...document.querySelectorAll('[data-testid^="office-tab-"]')].map((e) => `${e.getAttribute("aria-label")}${e.getAttribute("aria-selected") === "true" ? "*" : ""}`).join(" / "));
const press = async (id, wait = 1200) => { const e = await page.$(`[data-testid="${id}"]`); if (!e) return console.log("không thấy", id); await e.click(); await sleep(wait); };
const step = async (name) => { await ui.shot(`${prefix}-${name}`); console.log(String(name).padEnd(3), path().slice(0, 84), "|", await tabs()); };
try {
  await page.goto("http://127.0.0.1:8099/"); await sleep(4500); await step(1);
  await press("office-tab-projects"); await step(2);
  await press("office-tab-rooms");
  const link = await page.$('input[aria-label="Link mới"],input[aria-label="Link mời"],input[aria-label="Invite link"]');
  if (link) { await link.click(); await link.type(readFileSync(join(LAB, "vao.txt"), "utf8")); (await ui.click("Join room")) || (await ui.click("Vào phòng")); await sleep(2000); }
  await step(3);
  (await ui.click("Room Server model")) || (await ui.click("Phòng Server model")); await sleep(1200); await step(4);
  await press("office-tab-schedule"); await step(5);
  await press("office-tab-chat"); await page.click('[data-testid="office-recent"] [role=button]'); await sleep(2500); await step(6);
  await press("office-tab-rooms"); await step(7); // về đúng phòng đang mở dở
  await press("office-tab-chat"); await step(8); // về đúng chat đang mở dở
  await page.click("textarea"); await sleep(700); await step(9);
  await press("menu-button"); await step(10);
  await page.mouse.click(385, 300); await sleep(700);
  await press("office-new-chat"); await press("office-news"); await step(11);
} finally { await ui.close(); }
