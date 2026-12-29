// Thư mục cho bộ cài Windows: như app đã đóng gói, nhưng cả phần nền nằm trong một gói để cài nhanh.
// deskby-desktop/bung.cjs bung nó ra sau khi cài, thành đúng thư mục app ban đầu.
import { cpSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { packUpdate } from "./goi-cap-nhat.mjs";

const { LIST, PACK } = createRequire(import.meta.url)("../deskby-desktop/bung.cjs");

export async function dirForInstaller(appDir, outDir, build) {
  const backend = path.join(appDir, "resources", "nen");
  const resources = path.join(outDir, "resources");
  rmSync(outDir, { recursive: true, force: true });
  cpSync(appDir, outDir, {
    recursive: true,
    filter: (file) => path.resolve(file) !== path.resolve(backend),
  });
  const { list, pack } = await packUpdate(backend, resources, build);
  renameSync(path.join(resources, list.file), path.join(resources, LIST));
  renameSync(path.join(resources, pack.file), path.join(resources, PACK));
}
