// Chọn thư mục giao diện cho app máy tính. Không dùng gì của Electron để thử được bằng node.
const { existsSync, readFileSync, readdirSync, rmSync } = require("node:fs");
const path = require("node:path");

// "web" là tên dùng tới 0.0.3: bản dựng mới đè lên bản đang mở, nên đổi ngôn ngữ hay mở màn mới là thiếu file.
const NAME = /^web(-\d+)?$/;

function buildOf(dir) {
  try {
    return JSON.parse(readFileSync(path.join(dir, "ban.json"), "utf8")).build;
  } catch {
    return -1;
  }
}

/**
 * Máy dựng app để mỗi bản ở một thư mục `web-<số>` trong `home`; bản mới nhất thắng, không có thì dùng bản đi kèm app.
 * Gọi một lần lúc mở app: bản được chọn giữ tới khi thoát, các bản cũ hơn thì dọn.
 */
function chooseWeb(home, bundled) {
  let names = [];
  try {
    names = readdirSync(home).filter((name) => NAME.test(name));
  } catch {
    return bundled; // không phải máy dựng app
  }
  const found = names
    .map((name) => path.join(home, name))
    .map((dir) => ({ dir, build: existsSync(path.join(dir, "index.html")) ? buildOf(dir) : -1 }))
    .sort((a, b) => b.build - a.build);
  const newest = found[0];
  const chosen = newest && newest.build >= Math.max(0, buildOf(bundled)) ? newest.dir : bundled;
  for (const { dir } of found) {
    if (dir === chosen) continue;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // đang bị giữ thì lần mở sau dọn
    }
  }
  return chosen;
}

module.exports = { buildOf, chooseWeb };
