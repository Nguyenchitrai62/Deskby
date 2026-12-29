// Gói cập nhật cho app Windows: từng file nén riêng rồi nối liền nhau, kèm danh sách vị trí và mã băm.
// App chỉ tải đoạn chứa những file đã đổi, xem deskby-desktop/ban-moi.cjs.
// Chạy riêng: node scripts/goi-cap-nhat.mjs <thư mục app> <thư mục ra> <số bản>
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { constants, gzipSync, zstdCompress } from "node:zlib";
import { promisify } from "node:util";

// Node mặc định chỉ có 4 luồng cho việc đọc file và nén; phải đặt trước lượt dùng đầu tiên.
process.env.UV_THREADPOOL_SIZE ??= String(Math.max(4, availableParallelism() - 2));

const zstd = promisify(zstdCompress);
/** Báo trước cỡ file để bộ nén không xin bộ nhớ cho file lớn khi file chỉ vài KB. */
const compress = (body) =>
  zstd(body, {
    params: { [constants.ZSTD_c_compressionLevel]: 9 },
    pledgedSrcSize: body.length,
  });
/** Số file đọc và nén cùng lúc; ghi ra vẫn đúng thứ tự. */
const WIDTH = 64;

const sha256Of = (body) => createHash("sha256").update(body).digest("hex");

async function filesIn(root, at = "") {
  const found = [];
  for (const entry of await readdir(path.join(root, at), { withFileTypes: true })) {
    const name = at ? `${at}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...(await filesIn(root, name)));
    else found.push(name);
  }
  return found.sort();
}

/** Trả về phần `update` để ghi vào giấy báo bản mới. */
export async function packUpdate(appDir, outDir, build) {
  await mkdir(outDir, { recursive: true });
  const pack = { file: `deskby-${build}.pack`, size: 0 };
  const list = { file: `deskby-${build}.files.gz` };
  const out = createWriteStream(path.join(outDir, pack.file));
  const files = [];
  const names = await filesIn(appDir);
  for (let i = 0; i < names.length; i += WIDTH) {
    const packed = await Promise.all(
      names.slice(i, i + WIDTH).map(async (name) => {
        const body = await readFile(path.join(appDir, name));
        const small = body.length ? await compress(body) : Buffer.alloc(0);
        return { path: name, sha256: sha256Of(body), size: body.length, small };
      }),
    );
    for (const { small, ...file } of packed) {
      files.push({ ...file, offset: pack.size, length: small.length });
      pack.size += small.length;
      if (!out.write(small)) await once(out, "drain");
    }
  }
  out.end();
  await once(out, "finish");
  const body = gzipSync(JSON.stringify({ build, files }), { level: 9 });
  await writeFile(path.join(outDir, list.file), body);
  return { list: { ...list, size: body.length, sha256: sha256Of(body) }, pack };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [appDir, outDir, build] = process.argv.slice(2);
  console.log(JSON.stringify(await packUpdate(appDir, outDir, Number(build)), null, 1));
}
