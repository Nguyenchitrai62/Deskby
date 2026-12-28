// Bấm đúp Mo-Deskby.cmd là tới đây: bật Deskby nếu chưa chạy, rồi mở trình duyệt vào thẳng bằng tên quản trị.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { openDb } from "../lib/db.mjs";

const base = `http://127.0.0.1:${process.env.DESKBY_PORT || 8790}`;
const up = await fetch(`${base}/api/login`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
let db;
if (up) db = openDb(fileURLToPath(new URL("../data/deskby.db", import.meta.url)));
else {
  const { start } = await import("../server.mjs");
  const { deskby } = await start();
  db = deskby.db;
  if (!db.get("SELECT 1 FROM members")) deskby.addMember({ id: "quan_tri", name: userInfo().username, admin: true });
}
// Ai bấm được file này thì đã ngồi ở máy chạy Deskby, nên cấp phiên thẳng, khỏi hỏi mã.
const admin = db.get("SELECT id FROM members WHERE admin = 1 ORDER BY rowid");
const token = `phien_${randomBytes(24).toString("base64url")}`;
db.run("INSERT INTO sessions (hash, member_id, created) VALUES (?, ?, ?)", createHash("sha256").update(token).digest("hex"), admin.id, Date.now());
const url = `${base}/#vao-${token}`;
if (process.env.DESKBY_NO_BROWSER) console.log(url);
else if (process.platform === "win32") spawn("rundll32", ["url.dll,FileProtocolHandler", url], { detached: true, stdio: "ignore" }).unref();
else spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
if (up) db.close();
else console.log("Để cửa sổ này mở thì Deskby còn chạy. Đóng lại là Deskby tắt.");
