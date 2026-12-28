// Bản thử: ba người với trợ lí giả, chọn vai không cần mã. Không tốn quota, không gửi Slack thật.
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { start } from "../server.mjs";
import { getEngine } from "../../plugins/deskby/server/engines.mjs";

const dbPath = fileURLToPath(new URL("../data/demo.db", import.meta.url));
for (const tail of ["", "-wal", "-shm"]) rmSync(dbPath + tail, { force: true });
const { deskby } = await start({ dbPath, demo: true, assistant: { answer: (job) => getEngine("fake").run(job, {}) }, env: { ...process.env, DESKBY_PORT: "8791", DESKBY_URL: "" } });
const people = [
  ["an", "Trần Văn An", "Giao diện web, trang thanh toán"],
  ["binh", "Lê Văn Bình", "Server model, đưa model lên API"],
  ["cuong", "Phạm Văn Cường", "App điện thoại, thông báo"],
];
for (const [id, name, skills] of people) deskby.addMember({ id, name, skills, admin: id === "an" });
const room = deskby.createRoom("binh", "Server model", ["an", "cuong"]);
deskby.setAgentJoined("an", room, true);
deskby.setAgentJoined("binh", room, true);
