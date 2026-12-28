import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../lib/db.mjs";
import { Deskby } from "../lib/deskby.mjs";

const [id, name, slackId, skills] = process.argv.slice(2);
const db = openDb(join(process.env.DESKBY_DATA || fileURLToPath(new URL("../data", import.meta.url)), "deskby.db"));
const deskby = new Deskby({ db, slack: { send: async () => "simulated" } });
const first = !db.get("SELECT 1 FROM members");
try {
  const code = deskby.addMember({ id, name, slackId, skills, admin: first });
  console.log(`Đã thêm ${name}${first ? " (quản trị)" : ""}. Mã đăng nhập, chỉ hiện một lần:\n${code}`);
} catch (error) {
  console.error(`${error.message}\nCách dùng: npm run add -- <mã> "<tên>" [id Slack] ["phụ trách gì"]`);
  process.exitCode = 1;
}
deskby.close();
db.close();
