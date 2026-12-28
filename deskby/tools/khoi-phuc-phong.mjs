// Công cụ dành cho người host Deskby: xem danh sách phòng đang nằm trong thùng rác 7 ngày và khôi phục nếu xoá nhầm.
// Dùng:
//   node tools/khoi-phuc-phong.mjs          -> liệt kê các phòng đã xoá mềm
//   node tools/khoi-phuc-phong.mjs <roomId> -> khôi phục phòng đó
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../lib/db.mjs";
import { Deskby } from "../lib/deskby.mjs";
import { createSlack } from "../lib/slack.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const dbPath = process.env.DESKBY_DB || join(process.env.DESKBY_DATA || join(ROOT, "data"), "deskby.db");
const deskby = new Deskby({ db: openDb(dbPath), slack: createSlack() });

try {
  const id = process.argv[2] ? Number(process.argv[2]) : null;
  if (id) {
    const room = deskby.restoreRoom(id);
    console.log(`Đã khôi phục phòng #${room.id} "${room.name}".`);
  } else {
    const rows = deskby.deletedRooms();
    if (!rows.length) console.log("Không có phòng nào đang chờ xoá vĩnh viễn.");
    else {
      for (const r of rows) {
        const left = Math.max(0, Math.ceil((r.purgeAt - Date.now()) / 864e5));
        console.log(`#${r.id}  "${r.name}"  (tạo bởi ${r.createdBy}, xoá bởi ${r.deletedBy}, còn ~${left} ngày trước khi xoá hẳn)`);
      }
      console.log("\nKhôi phục: node tools/khoi-phuc-phong.mjs <mã phòng>");
    }
  }
} finally {
  deskby.close();
  deskby.db.close();
}
