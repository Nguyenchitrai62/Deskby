// Dựng app Deskby cho điện thoại và máy tính trên Windows: node scripts/build-deskby.mjs [apk] [web] [desktop]
// Không ghi gì thì dựng cả ba. Cần F:\Android (jdk, sdk, gradle/gradle.properties chứa khoá ký).
// Kết quả ở artifacts/. Bản mới cũng được để ở ~/.deskby-app: app trên điện thoại và máy tính tự lấy từ đó.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packUpdate } from "./goi-cap-nhat.mjs";
import { dirForInstaller } from "./bo-cai.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const app = path.join(root, "packages", "app");
const artifacts = path.join(root, "artifacts");
const latest = path.join(homedir(), ".deskby-app");
const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith("-"));
const wants = (part) => wanted.length === 0 || wanted.includes(part);

// Mỗi lần dựng tăng một số, để Android cho cài đè và app biết có bản mới.
const counter = path.join(app, "src", "deskby-app", "build.json");
const { version } = JSON.parse(
  readFileSync(path.join(app, "src", "deskby-app", "version.json"), "utf8"),
);
// Bản Android dựng song song là một tiến trình con, dùng chung số với bản đang dựng.
const shared = Number(process.env.DESKBY_BUILD) || null;
const build = shared ?? JSON.parse(readFileSync(counter, "utf8")).build + 1;
const notes = readFileSync(path.join(root, "scripts", "deskby-moi.txt"), "utf8").trim();

const base = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^(PASEO|PATH$)/i.test(key)),
);
Object.assign(base, {
  APP_VARIANT: "deskby",
  NODE_ENV: "production",
  CI: "1",
  EXPO_NO_TELEMETRY: "1",
  // Gói tô màu mã cần tar của Windows; tar của Git Bash hiểu "C:" là tên máy.
  Path: `C:\\Windows\\System32;${process.env.Path ?? process.env.PATH}`,
});

function run(command, cwd, env = base) {
  console.log(`\n> ${command}`);
  const { status } = spawnSync(command, { cwd, env, stdio: "inherit", shell: true });
  if (status !== 0) process.exit(status ?? 1);
}

function buildWeb() {
  const fresh = path.join(artifacts, "web");
  run(`npx expo export --platform web --output-dir "${fresh}"`, app);
  writeFileSync(path.join(fresh, "ban.json"), JSON.stringify({ build }));
  // Chép sang chỗ tạm rồi đổi tên, để app máy tính không bao giờ thấy bản chép dở.
  const next = path.join(latest, "web-moi");
  rmSync(next, { recursive: true, force: true });
  cpSync(fresh, next, { recursive: true });
  // Mỗi bản một thư mục: app đang mở vẫn đọc bản của nó, mở lại mới sang bản này (deskby-desktop/giao-dien.cjs).
  const target = path.join(latest, `web-${build}`);
  rmSync(target, { recursive: true, force: true });
  renameSync(next, target);
}

function buildApk() {
  const tools = process.env.DESKBY_ANDROID ?? "F:\\Android";
  const env = {
    ...base,
    JAVA_HOME: path.join(
      tools,
      readdirSync(tools).find((name) => name.startsWith("jdk-")),
    ),
    ANDROID_HOME: path.join(tools, "sdk"),
    GRADLE_USER_HOME: path.join(tools, "gradle"),
  };
  run("node postinstall.mjs", path.join(root, "packages/react-native-enriched-markdown"));
  // Số bản dựng, icon và quyền nằm trong phần do prebuild sinh ra nên luôn phải chạy.
  run("npx expo prebuild --platform android --no-install", app, env);
  rmSync(path.join(app, "android/app/build/generated/assets"), { recursive: true, force: true });
  // Nén thư viện native và mã JS cho file nhỏ, tải về điện thoại nhanh hơn.
  run(
    `.\\gradlew.bat -I "${path.join(root, "scripts", "android-duong-dan-ngan.gradle")}" assembleRelease --no-daemon --max-workers=4 -PreactNativeArchitectures=arm64-v8a -Pexpo.useLegacyPackaging=true -Pandroid.enableBundleCompression=true`,
    path.join(app, "android"),
    env,
  );
  const apk = path.join(artifacts, "deskby.apk");
  copyFileSync(path.join(app, "android/app/build/outputs/apk/release/app-release.apk"), apk);
  const file = path.join(latest, "deskby.apk");
  copyFileSync(apk, file);
  writeFileSync(
    path.join(latest, "ban-moi.json"),
    JSON.stringify({ build, file, size: statSync(file).size, notes }, null, 1),
  );
}

/** Bộ cài cho Windows. Số bản lấy từ giao diện đóng bên trong, vì dựng riêng phần này thì giao diện vẫn là bản cũ. */
async function buildDesktop() {
  const builder = path.join(root, "node_modules/.bin/electron-builder");
  const backend = path.join(artifacts, `nen-${build}`);
  run(`node scripts/dung-nen.mjs "${backend}"`, root);
  const pack = (options) =>
    run(
      `"${builder}" --win --x64 ${options} --config electron-builder.yml --publish never`,
      path.join(root, "deskby-desktop"),
      // electron-builder luôn ghép `from` vào thư mục dự án, nên phải là đường dẫn tương đối.
      { ...base, DESKBY_NEN: `../artifacts/nen-${build}` },
    );
  const unpacked = path.join(artifacts, "desktop", "win-unpacked");
  pack("--dir");
  // Thiếu thư mục nguồn thì electron-builder chỉ ghi một dòng rồi dựng tiếp.
  const command = "resources/nen/node_modules/@getpaseo/cli/bin/paseo";
  if (!existsSync(path.join(unpacked, command))) {
    console.error("App thiếu phần nền, không phát bản này");
    process.exit(1);
  }
  const forInstaller = path.join(artifacts, "desktop", "cho-bo-cai");
  await dirForInstaller(unpacked, forInstaller, build);
  pack(`--prepackaged "${forInstaller}"`);
  const file = path.join(latest, "Deskby-Setup.exe");
  copyFileSync(path.join(artifacts, "desktop", "Deskby-Setup.exe"), file);
  const body = readFileSync(file);
  const inside = JSON.parse(readFileSync(path.join(artifacts, "web", "ban.json"), "utf8")).build;
  const sha256 = createHash("sha256").update(body).digest("hex");
  // App đã cài cập nhật bằng gói này; bộ cài chỉ dùng cho lần cài đầu.
  const update = await packUpdate(unpacked, latest, inside);
  writeFileSync(
    path.join(latest, "ban-moi-windows.json"),
    JSON.stringify({ build: inside, file, size: body.length, sha256, notes, update }, null, 1),
  );
}

/** Chạy cùng lúc với bộ cài Windows; lời in ra nằm ở artifacts/apk.log. */
function buildApkAside() {
  const log = openSync(path.join(artifacts, "apk.log"), "w");
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "apk"], {
    env: { ...process.env, DESKBY_BUILD: String(build) },
    stdio: ["ignore", log, log],
  });
  return new Promise((resolve) => child.once("exit", resolve));
}

if (!shared) writeFileSync(counter, `{ "build": ${build} }\n`);
mkdirSync(artifacts, { recursive: true });
mkdirSync(latest, { recursive: true });
if (wants("web")) buildWeb();
// Metro đọc mã đã biên dịch của các gói dùng chung, nên phần này xong rồi mới chạy song song.
if (wants("desktop")) run("npm run build:server", root);
const aside = wants("apk") && wants("desktop") ? buildApkAside() : null;
if (wants("apk") && !aside) buildApk();
if (wants("desktop")) {
  await buildDesktop();
  // Gói của bản trước không còn ai lấy.
  for (const name of readdirSync(latest)) {
    const old = /^deskby-(\d+)\.(pack|files\.gz)$/.exec(name);
    if (old && Number(old[1]) < build) rmSync(path.join(latest, name), { force: true });
  }
}
if (aside && (await aside) !== 0) {
  console.error("Dựng Android hỏng, xem artifacts/apk.log");
  process.exit(1);
}
console.log(`Xong Deskby v${version}, bản ${build}`);
