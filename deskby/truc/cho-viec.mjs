// Phiên agent trong app chạy lệnh này dưới nền. Lệnh gửi câu trả lời vừa viết (nếu có), rồi ngồi chờ.
// Có việc mới thì ghi ra viec.md và kết thúc; app thấy lệnh kết thúc sẽ đánh thức phiên. Lúc chờ không tốn quota.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readEvents } from "../../plugins/paseo-office/server/sse.mjs";
import { SCHEMA, buildPrompt, toResult } from "../../plugins/paseo-office/server/prompt.mjs";
import { loadConfig } from "../station/station.mjs";
import { shareKnowledge } from "../../plugins/paseo-office/server/station.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const at = (name) => join(HERE, name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const finish = (text, code = 0) => { console.log(text); process.exit(code); };

let config;
try {
  config = loadConfig(process.env.OFFICE_STATION || join(HERE, "..", "station.json"));
} catch (error) {
  finish(`Chưa trực được: ${error.code === "ENOENT" ? "chưa có station.json, vào Deskby bấm Nối agent trên máy" : error.message}. Báo chủ rồi dừng, đừng chạy lại.`, 1);
}
const headers = { authorization: `Bearer ${config.key}` };

async function sendAnswer() {
  if (!existsSync(at("tra-loi.json"))) return;
  if (!existsSync(at("viec.json"))) return rmSync(at("tra-loi.json"));
  const { id, run } = JSON.parse(readFileSync(at("viec.json"), "utf8"));
  let result;
  try { result = toResult(JSON.parse(readFileSync(at("tra-loi.json"), "utf8"))); } catch { /* báo sai khuôn bên dưới */ }
  if (!result || result.kind === "error") finish("tra-loi.json sai khuôn, chưa gửi được. Viết lại đúng khuôn trong viec.md rồi chạy lại lệnh này.", 1);
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(`${config.office}/station/jobs/${id}/result`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ run, result }) });
      if (res.status < 500) break;
    } catch { /* mất mạng, thử lại */ }
    if (tries >= 20) finish("Không gửi được câu trả lời vì mất kết nối Deskby. Báo chủ rồi dừng.", 1);
    await sleep(Math.min(1000 * 2 ** tries, 15000));
  }
  rmSync(at("tra-loi.json"));
  rmSync(at("viec.json"));
}

await sendAnswer();
for (let wait = 1000; ; wait = Math.min(wait * 2, 15000)) {
  try {
    const res = await fetch(`${config.office}/station/events?app=1&engine=${encodeURIComponent(config.label || "Phiên trong app")}`, { headers });
    if (res.status === 401) finish("Khoá trong station.json không còn dùng được. Báo chủ tạo khoá mới, đừng chạy lại.", 1);
    if (res.ok) wait = 1000;
    for await (const event of readEvents(res.body)) {
      if (event.type === "replaced") finish("Một phiên khác đang trực thay. Dừng ở đây, đừng chạy lại.");
      if (event.type !== "job") continue;
      shareKnowledge(config.repo ?? HERE, config.share, at("tri-thuc"));
      const { rules, task } = buildPrompt(event, { folder: "Thư mục tri-thuc" });
      writeFileSync(at("viec.json"), JSON.stringify({ id: event.id, run: event.run }));
      writeFileSync(at("viec.md"), `# Việc ${event.id}\n\n${rules}\n\n## Khuôn của tra-loi.json\n\n${JSON.stringify(SCHEMA)}\n\n## Việc\n\n${task}\n`);
      finish("Có việc mới. Đọc viec.md, viết tra-loi.json, rồi chạy lại lệnh này dưới nền.");
    }
  } catch { /* Office tắt hoặc mất mạng, chờ rồi nối lại */ }
  await sleep(wait);
}
