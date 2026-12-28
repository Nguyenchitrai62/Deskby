// Cho người mất hết thiết bị vào lại tài khoản cũ. Chạy trên máy chủ:
//   node tools/lay-lai-tai-khoan.mjs          liệt kê tài khoản
//   node tools/lay-lai-tai-khoan.mjs <mã>     in mã thêm thiết bị, dùng một lần trong 10 phút
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../lib/db.mjs";
import { Deskby } from "../lib/deskby.mjs";
import { fullName } from "../lib/names.mjs";

const db = openDb(join(process.env.DESKBY_DATA || fileURLToPath(new URL("../data", import.meta.url)), "deskby.db"));
const deskby = new Deskby({ db, slack: { send: async () => "simulated" } });
const [id] = process.argv.slice(2);
try {
  if (id) {
    const { code } = deskby.createDeviceCode(id, { approved: true });
    console.log(`Mã cho ${fullName(db.get("SELECT name, tag FROM members WHERE id = ?", id))}: ${code}`);
    console.log("Trên máy mới: mở Phòng, nhập địa chỉ máy chủ, chọn đã dùng phòng ở máy khác, rồi nhập mã này trong 10 phút.");
  } else {
    for (const m of db.all("SELECT m.*, (SELECT COUNT(*) FROM room_members x WHERE x.member_id = m.id) AS rooms FROM members m WHERE blocked = 0 ORDER BY admin DESC, name")) {
      console.log(`${m.id}\t${fullName(m)}\t${m.rooms} phòng${m.admin ? "\tquản lý tổng" : ""}`);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
deskby.close();
db.close();
