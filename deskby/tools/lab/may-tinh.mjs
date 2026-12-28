// Mở thử app Deskby trên máy tính với Paseo tạm rồi chụp: node tools/lab/may-tinh.mjs
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { LAB, PORTS, REPO, sleep } from "./common.mjs";

const puppeteer = createRequire(join(LAB, "x.js"))("puppeteer-core");
const exe = process.env.DESKBY_EXE ?? join(REPO, "artifacts", "desktop", "win-unpacked", "Deskby.exe");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PASEO|ELECTRON)/i.test(key)));
const child = spawn(exe, ["--remote-debugging-port=9333", "--lang=vi"], { env: { ...env, DESKBY_DESKTOP_DATA: join(LAB, "may-tinh"), DESKBY_DESKTOP_NO_BACKEND: "1" }, stdio: "ignore" });
try {
  let browser;
  for (let i = 0; i < 30 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9333", defaultViewport: null }).catch(() => null); }
  const page = (await browser.pages())[0];
  page.on("pageerror", (e) => console.log("LỖI TRANG:", e.message.slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 200)); });
  await sleep(4000);
  const text = () => page.evaluate(() => document.body.innerText);
  const press = async (labels) => {
    const at = await page.evaluate((all) => { const e = [...document.querySelectorAll('[role=button],button,a,[tabindex="0"]')].filter((x) => x.getClientRects().length && all.some((l) => x.innerText?.trim() === l || x.getAttribute("aria-label") === l)).at(-1); const r = e?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; }, labels);
    if (at) await page.mouse.click(...at);
    return !!at;
  };
  if (await press(["Nối trực tiếp", "Kết nối trực tiếp", "Direct connection"])) {
    await sleep(1500);
    const [host, port] = await page.$$("input");
    for (const [el, value] of [[host, "127.0.0.1"], [port, String(PORTS.daemon)]]) { await el.focus(); await page.keyboard.down("Control"); await page.keyboard.press("KeyA"); await page.keyboard.up("Control"); await el.type(value); }
    await page.screenshot({ path: join(LAB, "anh", "mt-app-noi.png") });
    console.log("bấm nối:", await press(["Nối", "Kết nối", "Connect"]));
    await sleep(2500);
    console.log((await text()).split("\n").filter(Boolean).slice(-8).join(" / ").slice(0, 300));
    await sleep(1500);
  }
  await press(["Cho phép", "Allow"]);
  await sleep(2500);
  await press(["Bỏ qua", "Skip setup"]);
  await sleep(1500);
  await page.screenshot({ path: join(LAB, "anh", "mt-app.png") });
  console.log("địa chỉ:", page.url().slice(0, 60), "| có menu Deskby:", (await text()).includes("Có gì mới"), "| bản:", await page.evaluate(() => globalThis.__DESKBY_APP__?.build));
  await browser.close().catch(() => {});
} finally { child.kill(); }
