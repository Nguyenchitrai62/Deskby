// Chụp app riêng: mở app vào đâu, menu, cài đặt tiếng Việt, và đếm chữ tiếng Anh còn sót: node tools/lab/app-shots.mjs
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const ui = await open(true);
const { page } = ui;
const words = /\b(the|and|this|your|settings|loading|open|close|search|save|cancel|update|with|not|for)\b/i;
const english = async (name) => {
  const lines = [...new Set((await ui.text()).split("\n").map((l) => l.trim()).filter((l) => l.length > 3 && words.test(l) && !/[à-ỹđ]/i.test(l)))];
  console.log(`${name}: còn ${lines.length} dòng tiếng Anh`, lines.slice(0, 8));
};
try {
  await sleep(2500);
  console.log("mở app vào:", new URL(page.url()).pathname.slice(0, 60));
  await ui.shot("app-1");
  for (let i = 0; i < 3 && !(await ui.text()).includes("Tiện ích"); i++) { await page.mouse.click(34, 36); await sleep(900); }
  await page.mouse.click(34, 36);
  await sleep(900);
  await ui.shot("app-2");
  await english("menu");
  await page.goto(`${new URL(page.url()).origin}/settings/general`);
  await sleep(3500);
  await ui.shot("app-3");
  await english("cài đặt chung");
  await page.goto(`${new URL(page.url()).origin}/settings/appearance`);
  await sleep(2500);
  await ui.shot("app-4");
  await english("giao diện");
  await page.goto(`${new URL(page.url()).origin}/new`);
  await sleep(2500);
  await ui.shot("app-5");
  await english("chat mới");
} finally { await ui.close(); }
