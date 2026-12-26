// Chụp cách đi lại của app Paseo: node tools/lab/paseo-shots.mjs [may-tinh]
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const mobile = process.argv[2] !== "may-tinh";
const tag = process.argv[3] ?? "goc";
const ui = await open(mobile);
const buttons = () => ui.page.evaluate(() => [...document.querySelectorAll('[role=button],button,a,[role=tab]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.x >= 0 && r.x < innerWidth && r.y >= 0 && r.y < innerHeight; }).map((e) => (e.getAttribute("aria-label") || e.innerText || e.dataset.testid || "").trim().replace(/\n/g, " / ").slice(0, 50)).filter(Boolean).join(" ; "));
try {
  await ui.shot(`${tag}-1-mo-app`);
  if (mobile) { await ui.page.mouse.click(34, 36); await sleep(1000); }
  await ui.shot(`${tag}-2-menu`);
  console.log("MENU:", await buttons());
  const at = await ui.page.evaluate(() => { const e = [...document.querySelectorAll("*")].filter((x) => !x.children.length && /fp16/.test(x.textContent) && x.getClientRects().length).at(0); const r = e?.getBoundingClientRect(); return r && [r.x + 20, r.y + r.height / 2]; });
  if (at) await ui.page.mouse.click(...at); else console.log("không thấy phiên mẫu");
  await sleep(1800);
  await ui.shot(`${tag}-3-chat`);
  console.log("CHAT:", ui.page.url().replace(/^.*8099/, ""), await buttons());
  if (mobile) { await ui.page.mouse.click(34, 36); await sleep(1000); await ui.shot(`${tag}-4-menu-tu-chat`); }
} finally { await ui.close(); }
