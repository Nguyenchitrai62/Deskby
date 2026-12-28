// Đưa server phòng lên máy chủ khai ở noi-bo.json: node tools/dua-server.mjs. Chỉ chép mã và chạy lại container "deskby"; không đụng .env và data đã có trên đó.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { HOST, needHost, PORT, PROXY, SERVER } from "./noi-bo.mjs";

needHost();
const URL_FIRST = SERVER ?? "http://127.0.0.1:8790";
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
// Chỉ những gì server cần. Không gửi data, .env, station.json.
const FILES = ["deskby/server.mjs", "deskby/package.json", "deskby/lib", "deskby/public", "deskby/compose.yaml", "plugins/deskby/server", "plugins/deskby/shared"];

const run = (command, args, options = {}) => {
  const r = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
  if (r.status !== 0) { console.error(String(r.stderr || r.error)); process.exit(1); }
  return r.stdout;
};
const pack = run("C:/Windows/System32/tar.exe", ["-cf", "-", ...FILES], { encoding: "buffer" });
// Phần riêng của máy chủ này, ghép thêm vào compose.yaml: địa chỉ công khai, cổng, và các máy đứng giữa.
const override = `services:
  deskby:
    user: "1000:1000"
    volumes: ["./app:/app:ro", "./data:/data"]
    environment:
      DESKBY_URL: "${URL_FIRST}"
${PROXY ? `      DESKBY_PROXY: "${PROXY}"\n` : ""}${PORT && PORT !== 8790 ? `    ports: ["${PORT}:8790"]\n` : ""}`;
const remote = `set -e
mkdir -p ~/src/deskby/app/deskby ~/src/deskby/data && cd ~/src/deskby && chmod 700 data
tar -xf - -C app
cp app/deskby/compose.yaml compose.yaml
cat > compose.override.yaml <<'HET'
${override}HET
[ -f .env ] || { umask 077; printf '# Dia chi cong khai cua Deskby. Doi dong nay roi chay: docker compose up -d\\nDESKBY_URL=${URL_FIRST}\\n' > .env; }
docker compose up -d --force-recreate 2>&1 | tail -2
for i in 1 2 3 4 5 6 7 8 9 10; do curl -fsS -o /dev/null http://127.0.0.1:8790/api/hello && break; sleep 1; done
docker logs --tail 3 deskby 2>&1`;
process.stdout.write(run("ssh", ["-o", "BatchMode=yes", HOST, remote], { input: pack }).toString());
