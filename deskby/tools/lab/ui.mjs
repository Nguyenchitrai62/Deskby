// Điều khiển app Paseo trong Chrome ẩn.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { LAB, PORTS, sleep } from "./common.mjs";

const puppeteer = createRequire(join(LAB, "x.js"))("puppeteer-core");
const OUT = join(LAB, "anh");
mkdirSync(OUT, { recursive: true });
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";

export async function open(mobile) {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, args: process.env.LAB_LANG ? [`--lang=${process.env.LAB_LANG}`] : [], userDataDir: join(LAB, "chrome"),
    defaultViewport: mobile ? { width: 393, height: 852, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { width: 1280, height: 800 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("LỖI TRANG:", e.message.slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes(":6767")) console.log("console:", m.text().slice(0, 260)); });
  const selectAll = async () => { await page.keyboard.down("Control"); await page.keyboard.press("KeyA"); await page.keyboard.up("Control"); };
  const ui = {
    page,
    close: () => browser.close(),
    text: () => page.evaluate(() => document.body.innerText),
    shot: (name) => page.screenshot({ path: join(OUT, `${mobile ? "dt" : "mt"}-${name}.png`) }),
    async click(label, { hold = 30 } = {}) {
      const at = await page.evaluate((t) => {
        const all = [...document.querySelectorAll('[role=button],button,a,[tabindex="0"],[role=switch],input[type=checkbox]')]
          .filter((e) => e.getClientRects().length && (e.getAttribute("aria-label") === t || e.innerText?.trim() === t));
        all.at(-1)?.scrollIntoView({ block: "nearest" });
        const r = all.at(-1)?.getBoundingClientRect();
        return r && [r.x + r.width / 2, r.y + r.height / 2];
      }, label);
      if (!at) { console.log("không thấy nút:", label); return false; }
      await page.mouse.move(...at);
      await page.mouse.down();
      await sleep(hold);
      await page.mouse.up();
      await sleep(500);
      return true;
    },
    async fill(label, value) {
      const input = await page.$(`input[aria-label="${label}"],textarea[aria-label="${label}"]`);
      if (!input) { console.log("không thấy ô:", label); return; }
      await input.click();
      await selectAll();
      await input.type(value);
    },
    async wait(t, ms = 8000) {
      for (const start = Date.now(); Date.now() - start < ms; await sleep(50)) if ((await ui.text()).includes(t)) return true;
      console.log("KHÔNG THẤY:", t);
      return false;
    },
    async escape() { await page.keyboard.press("Escape"); await sleep(900); },
  };
  await page.goto(`http://127.0.0.1:${PORTS.web}/`);
  if (process.env.LAB_LANG) {
    await page.evaluate((language) => { const k = "@paseo:app-settings"; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? "{}"), language })); }, process.env.LAB_LANG);
    await page.reload();
  }
  await sleep(3000);
  if ((await ui.text()).includes("Direct connection")) {
    await ui.click("Direct connection");
    const [host, port] = await page.$$("input");
    for (const [el, value] of [[host, "127.0.0.1"], [port, String(PORTS.daemon)]]) { await el.click(); await selectAll(); await el.type(value); }
    await ui.click("Connect");
    await sleep(3500);
  }
  if ((await ui.text()).includes("Allow plugin in this app?")) await ui.click("Allow");
  if ((await ui.text()).includes("Skip setup")) await ui.click("Skip setup");
  await sleep(500);
  return ui;
}
