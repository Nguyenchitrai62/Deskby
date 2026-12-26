// Giả làm điện thoại đang chạy bản cũ: thấy thẻ "Có bản app mới", bấm tải, so file nhận được với file gốc. node tools/lab/cap-nhat.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const latest = JSON.parse(readFileSync(join(homedir(), ".office-app", "ban-moi.json"), "utf8"));
const source = readFileSync(latest.file);
const ui = await open(true);
const { page } = ui;
try {
  // Thay phần cài native bằng bộ nhận giả; đặt trước khi plugin được nạp.
  await page.evaluateOnNewDocument(() => {
    const parts = [];
    let size = 0;
    const update = { begin: async () => { parts.length = 0; size = 0; }, append: async (b) => { const bytes = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)); parts.push(bytes); size += bytes.length; return size; }, install: async () => { globalThis.daCai = await new Blob(parts).arrayBuffer().then((x) => crypto.subtle.digest("SHA-256", x)).then((h) => [...new Uint8Array(h)].map((n) => n.toString(16).padStart(2, "0")).join("")); } };
    Object.defineProperty(globalThis, "__OFFICE_APP__", { configurable: true, get: () => ({ build: 1, platform: "android", update }), set() {} });
  });
  await page.reload();
  await sleep(5000);
  if (!(await ui.text()).includes("Có bản app mới")) { for (let i = 0; i < 3 && !(await ui.text()).includes("Tiện ích"); i++) { await page.mouse.click(34, 36); await sleep(900); } await ui.click("Có gì mới"); await sleep(1500); }
  await ui.shot("cap-nhat");
  const t0 = Date.now();
  await ui.click("Tải và cài");
  let hash = null;
  while (!hash && Date.now() - t0 < 40000) { await sleep(300); hash = await page.evaluate(() => globalThis.daCai ?? null); }
  console.log(`bản ${latest.build}: ${((Date.now() - t0) / 1000).toFixed(1)} giây, file nhận được ${hash === createHash("sha256").update(source).digest("hex") ? "khớp" : "KHÔNG KHỚP"}`);
} finally { await ui.close(); }
