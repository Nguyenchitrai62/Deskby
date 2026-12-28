// Đưa file cài app Android và Windows vừa dựng lên server phòng (khai ở noi-bo.json), để mọi người cập nhật: node tools/dua-app.mjs [android] [windows]
// Cài lần đầu: mở <địa chỉ server>/deskby.apk hoặc <địa chỉ server>/Deskby-Setup.exe khi cùng mạng với server.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { HOST, needHost } from "./noi-bo.mjs";

needHost();
const ssh = (command, input) => {
  const r = spawnSync("ssh", ["-o", "BatchMode=yes", HOST, command], { input, encoding: "utf8", maxBuffer: 1e8 });
  if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
  return r.stdout;
};
const APPS = {
  android: { note: "ban-moi.json", name: "deskby.apk" },
  windows: { note: "ban-moi-windows.json", name: "Deskby-Setup.exe" },
};
const wanted = process.argv.slice(2);
for (const [kind, { note, name }] of Object.entries(APPS)) {
  const from = join(homedir(), ".deskby-app", note);
  if (wanted.length ? !wanted.includes(kind) : !existsSync(from)) continue;
  const { file, ...latest } = JSON.parse(readFileSync(from, "utf8"));
  const body = readFileSync(file);
  const text = JSON.stringify({ ...latest, size: body.length, sha256: createHash("sha256").update(body).digest("hex") });
  // Chép xong mới thay file rồi thay giấy báo. Máy nào lấy đúng lúc đang thay sẽ thấy mã băm không khớp và tự lấy lại.
  ssh(`mkdir -p ~/src/deskby/data/app && cd ~/src/deskby/data/app && cat > ${name}.moi && mv ${name}.moi ${name}`, body);
  ssh(`cd ~/src/deskby/data/app && cat > ${note}.moi && mv ${note}.moi ${note}`, text);
  console.log(`Server đang có bản ${latest.build} cho ${kind}`);
}
