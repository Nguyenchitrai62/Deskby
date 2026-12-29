// Bung phần nền sau khi cài. Bộ cài mang nó trong một gói, vì chép gần mười nghìn file nhỏ bằng trình cài mất hơn một phút.
// Bộ cài gọi file này bằng Deskby.exe ở chế độ Node; lúc đó hỏng giữa chừng thì app gọi lại khi mở (main.cjs).
const path = require("node:path");
const { gunzipSync, zstdDecompressSync } = require("node:zlib");

// fs của Electron có thêm lớp đọc asar, ghi hàng nghìn file bằng nó chậm gấp ba. Ngoài Electron thì không có original-fs.
const fs = process.versions.electron ? require("original-fs") : require("node:fs");

const PACK = "nen.pack";
const LIST = "nen.files.gz";

const packed = (resources) => fs.existsSync(path.join(resources, PACK));

/** Gói chỉ được xoá khi mọi file đã ghi xong, nên còn gói nghĩa là phải bung lại. */
function unpack(resources) {
  if (!packed(resources)) return;
  const { files } = JSON.parse(gunzipSync(fs.readFileSync(path.join(resources, LIST))).toString());
  const pack = fs.readFileSync(path.join(resources, PACK));
  const made = new Set();
  for (const { path: name, offset, length, size } of files) {
    const file = path.join(resources, "nen", name);
    const folder = path.dirname(file);
    if (!made.has(folder)) fs.mkdirSync(folder, { recursive: true });
    made.add(folder);
    const body = size ? zstdDecompressSync(pack.subarray(offset, offset + length)) : "";
    fs.writeFileSync(file, body);
  }
  fs.rmSync(path.join(resources, PACK), { force: true });
  fs.rmSync(path.join(resources, LIST), { force: true });
}

if (process.env.ELECTRON_RUN_AS_NODE && process.argv[1] === __filename) unpack(process.argv[2]);

module.exports = { LIST, PACK, packed, unpack };
