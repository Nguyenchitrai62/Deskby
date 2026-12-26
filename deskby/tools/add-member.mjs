import { fileURLToPath } from "node:url";
import { openDb } from "../lib/db.mjs";
import { Office } from "../lib/office.mjs";

const [id, name, slackId, skills] = process.argv.slice(2);
const db = openDb(fileURLToPath(new URL("../data/office.db", import.meta.url)));
const office = new Office({ db, slack: { send: async () => "simulated" } });
const first = !db.get("SELECT 1 FROM members");
try {
  const code = office.addMember({ id, name, slackId, skills, admin: first });
  console.log(`Đã thêm ${name}${first ? " (quản trị)" : ""}. Mã đăng nhập, chỉ hiện một lần:\n${code}`);
} catch (error) {
  console.error(`${error.message}\nCách dùng: npm run add -- <mã> "<tên>" [id Slack] ["phụ trách gì"]`);
  process.exitCode = 1;
}
office.close();
db.close();
