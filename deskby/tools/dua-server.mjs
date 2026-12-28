// Cập nhật server phòng trên máy chủ khai ở noi-bo.json: node tools/dua-server.mjs [nhánh]
// Máy chủ đã clone repo ở ~/src/deskby (dựng lần đầu: docs/deskby/hosting.md). Ở đây chỉ kéo mã mới và chạy lại, không đụng .env và dữ liệu.
import { spawnSync } from "node:child_process";
import { HOST, needHost } from "./noi-bo.mjs";

needHost();
const branch = process.argv[2] ?? "";
if (!/^[\w./-]*$/.test(branch)) { console.error("Tên nhánh không hợp lệ"); process.exit(1); }
const pull = branch
  ? `git remote set-branches origin ${branch} && git fetch -q --depth 1 origin ${branch} && git checkout -q -B ${branch} origin/${branch}`
  : "git pull -q --ff-only";
const remote = `set -e
cd ~/src/deskby
${pull}
git log --oneline -1
cd deskby
docker compose up -d --force-recreate 2>&1 | tail -1
for i in 1 2 3 4 5 6 7 8 9 10; do curl -fsS http://$(docker compose port deskby 8790)/api/hello 2>/dev/null && break; sleep 1; done
echo
docker logs --tail 3 deskby 2>&1`;
const { status } = spawnSync("ssh", ["-o", "BatchMode=yes", HOST, remote], { stdio: ["ignore", "inherit", "inherit"] });
process.exit(status ?? 1);
