// Chạy trạm bằng dòng lệnh: `npm run station [file cấu hình]`. Phần làm việc thật nằm trong plugin Paseo.
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runStation } from "../../plugins/paseo-office/server/station.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

export function loadConfig(path) {
  const config = { engine: "claude", share: [], folders: [], timeoutSec: 300, ...JSON.parse(readFileSync(path, "utf8")) };
  for (const key of ["office", "key"]) if (!config[key]) throw new Error(`station.json thiếu "${key}"`);
  if (config.share.length && !(config.repo && statSync(config.repo).isDirectory())) throw new Error('station.json thiếu "repo"');
  return config;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const path = resolve(process.argv[2] ?? join(ROOT, "station.json"));
  try {
    const config = loadConfig(path);
    if (!config.share.length) console.log("Chưa chia sẻ tri thức nào: agent sẽ gần như chuyển hết việc cho bạn. Khai \"share\" trong station.json.");
    await runStation(config, { workdir: join(ROOT, "data", "chia-se", path.split(/[\\/]/).at(-1).replace(/\.json$/, "")) });
  } catch (error) {
    console.error(error.code === "ENOENT" ? `Không thấy ${path}. Chép station.example.json thành station.json rồi điền.` : error.message);
    process.exitCode = 1;
  }
}
