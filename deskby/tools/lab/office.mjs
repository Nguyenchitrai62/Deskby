// Server Office giả: ba người, hai agent giả.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runStation } from "../../../plugins/paseo-office/server/station.mjs";
import { openDb } from "../../lib/db.mjs";
import { Office } from "../../lib/office.mjs";
import { createSlack } from "../../lib/slack.mjs";
import { createApp } from "../../server.mjs";
import { LAB, PORTS, sleep } from "./common.mjs";

const office = new Office({ db: openDb(), slack: createSlack({}) });
const url = `http://127.0.0.1:${PORTS.office}`;
await new Promise((ok) => createApp(office).listen(PORTS.office, "127.0.0.1", ok));
const login = office.addMember({ id: "an", name: "Trần Văn An", admin: true, skills: "Web, API" });
office.addMember({ id: "binh", name: "Lê Văn Bình", skills: "Server model" });
office.addMember({ id: "cuong", name: "Phạm Văn Cường", skills: "mobile" });
const room = office.createRoom("an", "Server model", ["binh", "cuong"]);
office.createRoom("binh", "Lỗi trang đăng nhập", ["an"]);
// Agent của An được sửa mã một repo nháp, theo chế độ hỏi trước.
const repo = join(LAB, "Repo_nhap");
if (!existsSync(join(repo, ".git"))) {
  mkdirSync(repo, { recursive: true });
  writeFileSync(join(repo, "a.txt"), "a\n");
  for (const args of [["init", "-q"], ["add", "-A"], ["-c", "user.name=a", "-c", "user.email=a@b.c", "commit", "-q", "-m", "dau"]]) execFileSync("git", ["-C", repo, ...args]);
}
const plans = new Map();
const code = { propose: (id, plan) => plans.set(id, plan), approved: (id) => plans.get(id) ?? null, done() {} };
for (const id of ["an", "binh"]) {
  runStation({ office: url, key: office.newStationKey(id), engine: "fake", share: [], timeoutSec: 30, delayMs: 1500, ...(id === "an" && { mode: "ask", repos: [repo], code }) }, { log() {}, workdir: join(LAB, "tri-thuc", id) });
}
await sleep(700);
office.setAgentJoined("binh", room, true);
office.setAgentJoined("an", room, true);
office.post("binh", room, "Chào An, server SIT đang chạy bản nào nhỉ?");
office.post("binh", room, "Mình cần gấp để chốt với bên khách");
writeFileSync(join(LAB, "vao.txt"), `${url}/#vao-${login}`);

// Kịch bản chụp ảnh ghi file này để đóng vai người khác nhắn tin.
const line = join(LAB, "noi.json");
writeFileSync(line, "{}");
let last = "{}";
setInterval(() => {
  const text = readFileSync(line, "utf8");
  if (text === last) return;
  let next;
  try { next = JSON.parse(text); } catch { return; }
  last = text;
  if (next.who) office.post(next.who, room, next.text);
}, 100);
