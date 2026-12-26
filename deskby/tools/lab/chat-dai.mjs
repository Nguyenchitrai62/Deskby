// Đo việc mở một chat có lượt rất dài, trên máy giả lập chậm 6 lần: node tools/lab/chat-dai.mjs [số bước, mặc định 600]
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { HOME, LAB, CLI, sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const steps = process.argv[2] ?? "600";
const busy = process.argv.includes("dang-chay");
const title = `Lượt dài ${steps}${busy ? " đang chạy" : ""}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PASEO/i.test(key)));
const paseo = (...args) => execFileSync(process.execPath, [CLI, "--home", HOME, ...args], { encoding: "utf8", env });
if (!JSON.parse(paseo("ls", "--json")).some((a) => (a.name ?? a.title) === title)) {
  paseo("run", "--no-wait", "--provider", "gia/default", "--cwd", join(LAB, "du-an", "web-app"), "--title", title, `làm ${steps} bước${busy ? ", đang chạy" : ""}`);
  await sleep(6000);
}
const ui = await open(true);
const { page } = ui;
const row = (label) => page.evaluate((t) => { const e = [...document.querySelectorAll("[role=button],button")].find((x) => x.getAttribute("aria-label") === t); e?.scrollIntoView({ block: "center" }); const r = e?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; }, label);
const has = (t) => page.evaluate((x) => document.body.innerText.includes(x), t);
const menu = async () => { for (let i = 0; i < 4 && !(await page.evaluate(() => { const e = [...document.querySelectorAll("*")].find((x) => !x.children.length && x.textContent === "Có gì mới"); const r = e?.getBoundingClientRect(); return !!r && r.x >= 0 && r.x < innerWidth && !!document.elementFromPoint(r.x + 3, r.y + 5) && e.parentElement.parentElement.contains(document.elementFromPoint(r.x + 3, r.y + 5)); })); i++) { await page.mouse.click(34, 36); await sleep(900); } };
try {
  await menu();
  const other = await row("Kiểm tra log train đêm qua");
  await page.mouse.click(...other);
  await sleep(1500);
  await menu();
  const at = await row(title);
  await page.evaluate(() => { window.dai = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.dai.push(e.duration); }).observe({ entryTypes: ["longtask"] }); });
  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  let bytes = 0;
  cdp.on("Network.webSocketFrameReceived", (e) => { bytes += e.response.opcode === 2 ? e.response.payloadData.length * 0.75 : e.response.payloadData.length; });
  await page.emulateCPUThrottling(6);
  const t0 = Date.now();
  await page.mouse.click(...at);
  while (!(await has("Kết luận: xong hết")) && Date.now() - t0 < 25000) await sleep(30);
  const shown = Date.now() - t0;
  await sleep(3000);
  const long = await page.evaluate(() => window.dai);
  const nodes = await page.evaluate(() => document.querySelectorAll("*").length);
  const first = await page.evaluate(() => /Bước (\d+): đã xem/.exec(document.body.innerText)?.[1]);
  console.log(`${title}: hiện sau ${shown} ms, khựng lâu nhất ${Math.round(Math.max(0, ...long))} ms, tổng khựng ${Math.round(long.reduce((a, b) => a + b, 0))} ms, ${nodes} phần tử, tải về ${Math.round(bytes / 1024)} KB, dòng cũ nhất đang có: bước ${first}`);
  await page.emulateCPUThrottling(1);
  await ui.shot("chat-dai");
  if (process.argv.includes("cuon")) {
    for (let i = 0; i < 12; i++) {
      await page.mouse.move(200, 400);
      await page.mouse.wheel({ deltaY: -4000 });
      await sleep(500);
    }
    console.log("lăn lên thấy tới bước", await page.evaluate(() => /Bước (\d+): đã xem/.exec(document.body.innerText)?.[1]), "| thấy tin đã giao:", await has(`làm ${steps} bước`));
    await ui.shot("chat-dai-tren");
  }
} finally { await ui.close(); }
