// Chụp màn hình cài đặt Office và công tắc tự mở cùng Windows, không bấm gì: node tools/lab/cai-dat.mjs
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const ui = await open(true);
try {
  const host = /\/h\/([^/]+)/.exec(ui.page.url())?.[1] ?? (await ui.page.evaluate(() => /srv_\w+/.exec(document.body.innerHTML)?.[0]));
  const base = new URL(ui.page.url()).origin;
  await ui.page.goto(`${base}/h/${host}/plugin/paseo-office/surface/lich`);
  await sleep(3500);
  await ui.shot("cai-1");
  console.log("Lịch có công tắc:", (await ui.text()).includes("Mở Paseo cùng Windows"));
  await ui.page.goto(`${base}/settings/hosts/${host}/plugins`);
  await sleep(3000);
  await ui.shot("cai-2");
  console.log((await ui.text()).split("\n").filter(Boolean).slice(0, 14).join(" / "));
} finally { await ui.close(); }
