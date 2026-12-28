// Gói phần nền thành một bộ đứng riêng để đóng vào app Windows: node scripts/dung-nen.mjs <thư mục mới>
// Cần `npm run build:server` trước. Bộ này không trỏ về repo, nên sửa mã hay dựng lại không đụng bản đã cài.
// Thư mục đích phải chưa có: script không xoá gì, bản dựng cũ để người dọn.
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const PACKAGES = ["protocol", "relay", "client", "highlight", "plugin", "server", "cli"];

const out = process.argv[2] && path.resolve(process.argv[2]);
if (!out || existsSync(out)) {
  console.error(out ? `Đã có sẵn ${out}, hãy chọn thư mục mới` : "Thiếu thư mục đích");
  process.exit(1);
}

function run(command, cwd) {
  console.log(`\n> ${command}`);
  const { status } = spawnSync(command, { cwd, stdio: "inherit", shell: true });
  if (status !== 0) process.exit(status ?? 1);
}

const archives = path.join(out, "goi");
mkdirSync(archives, { recursive: true });
const workspaces = PACKAGES.map((name) => `-w @getpaseo/${name}`).join(" ");
run(`npm pack --ignore-scripts --silent --pack-destination "${archives}" ${workspaces}`, root);

const files = readdirSync(archives);
const dependencies = {};
for (const name of PACKAGES) {
  const file = files.find((entry) => entry.startsWith(`getpaseo-${name}-`));
  dependencies[`@getpaseo/${name}`] = `file:goi/${file}`;
}
const versionFile = path.join(root, "packages/app/src/office-app/version.json");
const manifest = {
  name: "deskby-nen",
  version: JSON.parse(readFileSync(versionFile, "utf8")).version,
  private: true,
  dependencies,
  overrides: Object.fromEntries(Object.keys(dependencies).map((name) => [name, `$${name}`])),
};
writeFileSync(path.join(out, "package.json"), JSON.stringify(manifest, null, 1));
run("npm install --omit=dev --no-audit --no-fund --loglevel=error", out);

// Các bản vá của repo, chỉ lấy những thư viện có trong bộ này.
const patches = path.join(out, "patches");
mkdirSync(patches);
for (const file of readdirSync(path.join(root, "patches"))) {
  const name = file.replace(/\+[^+]+\.patch$/, "").replace("+", "/");
  if (!existsSync(path.join(out, "node_modules", name, "package.json"))) continue;
  copyFileSync(path.join(root, "patches", file), path.join(patches, file));
}
run(`node "${path.join(root, "node_modules/patch-package/index.js")}" --error-on-fail`, out);

// Lệnh `paseo` mà agent gọi được, chạy bằng chính Deskby.exe (nằm ở resources/nen).
const shim = [
  "@echo off",
  "setlocal",
  'set "ELECTRON_RUN_AS_NODE=1"',
  'set "PASEO_NODE_ENV=production"',
  'set "PASEO_CLI=%~f0"',
  '"%~dp0..\\..\\Deskby.exe" --disable-warning=DEP0040 "%~dp0node_modules\\@getpaseo\\cli\\bin\\paseo" %*',
  "exit /b %errorlevel%",
  "",
];
writeFileSync(path.join(out, "paseo.cmd"), shim.join("\r\n"));
console.log(`Xong phần nền: ${out}`);
