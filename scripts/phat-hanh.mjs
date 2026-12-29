// Đưa bản vừa dựng lên GitHub Releases: node scripts/phat-hanh.mjs. Cần đã đẩy main, và ~/.deskby-app có đủ APK, bộ cài Windows.
// File cài đi qua một nhánh tạm; GitHub Actions trong nhánh đó tạo bản phát hành rồi tự xoá nhánh. Máy này chỉ cần quyền git push.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const { version } = read(path.join(root, "packages/app/src/deskby-app/version.json"));
const { build } = read(path.join(root, "packages/app/src/deskby-app/build.json"));
const built = path.join(homedir(), ".deskby-app");
const tag = `v${version}`;
// Mỗi lần gửi một tên riêng, để không bao giờ phải ghi đè nhánh cũ.
const branch = `release-files/${tag}/${Date.now()}`;
// GitHub không nhận file từ 100 MB, và nhắc từ 50 MB.
const PART = 45 * 1024 * 1024;

for (const note of ["ban-moi.json", "ban-moi-windows.json"]) {
  if (read(path.join(built, note)).build !== build) {
    throw new Error(`${note} không phải bản ${build}, dựng lại đã`);
  }
}

const git = (cwd, ...args) =>
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
const remote = git(root, "remote", "get-url", "origin");
const head = git(root, "rev-parse", "HEAD");
if (git(root, "ls-remote", "origin", "refs/heads/main").split("\t")[0] !== head) {
  throw new Error("main trên GitHub chưa có commit này, đẩy lên đã");
}

const changes = readFileSync(path.join(root, "CHANGELOG.md"), "utf8")
  .split(/^## /m)
  .find((part) => part.startsWith(`${version} `));
if (!changes) throw new Error(`CHANGELOG.md chưa có mục ${version}`);

const dir = mkdtempSync(path.join(tmpdir(), "deskby-"));
const sums = [];
// App đang cài đọc file này để biết có bản mới, xem plugins/deskby/server/app-update.ts.
const update = { version, build, notes: read(path.join(built, "ban-moi.json")).notes };
/** Chia nhỏ để đẩy lên được, và ghi mã băm để Actions ghép xong thì soát. */
function send(from, to) {
  const body = readFileSync(path.join(built, from));
  const sha256 = createHash("sha256").update(body).digest("hex");
  sums.push(`${sha256}  ${to}`);
  for (let i = 0; i * PART < body.length; i++) {
    writeFileSync(path.join(dir, `${to}.part${i}`), body.subarray(i * PART, (i + 1) * PART));
  }
  return { file: to, size: body.length, sha256 };
}
update.android = send("deskby.apk", `Deskby-${version}.apk`);
update.windows = send("Deskby-Setup.exe", `Deskby-Setup-${version}.exe`);
// App máy tính từ 0.0.5 chỉ lấy phần đã đổi trong gói này, không tải bộ cài.
const changed = read(path.join(built, "ban-moi-windows.json")).update;
if (!changed) throw new Error("Chưa có gói cập nhật Windows, dựng lại đã");
for (const { file } of [changed.list, changed.pack]) send(file, file);
update.windows.update = changed;
writeFileSync(path.join(dir, "deskby-update.json"), JSON.stringify(update, null, 1));
writeFileSync(path.join(dir, "SHA256SUMS.txt"), `${sums.join("\n")}\n`);
writeFileSync(
  path.join(dir, "notes.md"),
  `| Device | File |
|---|---|
| Android | \`Deskby-${version}.apk\` |
| Windows | \`Deskby-Setup-${version}.exe\` |

The Windows app includes everything your computer needs, Paseo is not required. The Android app connects to that computer: scan the QR code from **Connect your phone with a QR code**. The Windows installer is not code-signed yet, so Windows may warn you: choose **More info**, then **Run anyway**.

${changes.split("\n").slice(1).join("\n").trim()}
`,
);
mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
copyFileSync(
  path.join(root, "scripts", "phat-hanh.yml"),
  path.join(dir, ".github", "workflows", "release.yml"),
);

git(dir, "init", "-q", "-b", branch);
git(dir, "config", "core.autocrlf", "false");
git(dir, "config", "user.name", git(root, "config", "user.name"));
git(dir, "config", "user.email", git(root, "config", "user.email"));
git(dir, "add", "-A");
git(dir, "commit", "-q", "-m", `Files for ${tag}`);
if (!git(root, "tag", "--list", tag)) git(root, "tag", "-a", tag, "-m", `Deskby ${version}`);
git(root, "push", "origin", tag);
git(dir, "push", remote, `HEAD:refs/heads/${branch}`);
rmSync(dir, { recursive: true, force: true });
console.log(`Đã gửi ${tag}. Xem ở ${remote.replace(/\.git$/, "")}/releases sau vài phút.`);
