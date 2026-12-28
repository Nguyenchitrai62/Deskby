// Dựng lại APK khi chỉ sửa mã JS, không tăng số bản và không phát: node tools/lab/dung-nhanh.mjs → data/lab/apk/thu.apk
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LAB, REPO } from "./common.mjs";

const app = join(REPO, "packages", "app"), tools = process.env.DESKBY_ANDROID ?? "F:\\Android";
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PASEO|PATH$)/i.test(k)));
Object.assign(env, { APP_VARIANT: "deskby", NODE_ENV: "production", CI: "1", EXPO_NO_TELEMETRY: "1", Path: `C:\\Windows\\System32;${process.env.Path ?? process.env.PATH}`, JAVA_HOME: join(tools, readdirSync(tools).find((n) => n.startsWith("jdk-"))), ANDROID_HOME: join(tools, "sdk"), GRADLE_USER_HOME: join(tools, "gradle") });
if (!existsSync(join(app, "android", "gradlew.bat"))) for (const [command, cwd] of [["node postinstall.mjs", join(REPO, "packages", "react-native-enriched-markdown")], ["npx expo prebuild --platform android --no-install", app]]) {
  const { status } = spawnSync(command, { cwd, env, stdio: "inherit", shell: true });
  if (status) process.exit(status);
}
rmSync(join(app, "android/app/build/generated/assets"), { recursive: true, force: true });
// Bản này chỉ để thử trên máy ảo: bộ dịch ARM của nó làm Math.random() trả về số khổng lồ, nanoid ra toàn "undefined" và
// mọi màn hình trùng mã. Sửa tạm nanoid trong lúc dựng rồi trả lại như cũ. Điện thoại thật không bị.
const touched = ["index.js", "index.cjs"].map((n) => join(REPO, "node_modules", "nanoid", "non-secure", n)).map((file) => ({ file, original: readFileSync(file, "utf8") }));
const byCount = `let nanoid = (size = 21) => {
  const n = (globalThis.__demMa = (globalThis.__demMa ?? 0) + 1);
  if (n === 1) { const r = Math.random(); console.warn("[may ao]", r, r * 64, (r * 64) | 0, Math.floor(r * 64), Math.random(), Math.random()); }
  return "thu" + Date.now().toString(36) + "-" + n;`;
for (const { file, original } of touched) {
  const patched = original.replace(/let nanoid = \(size = 21\) => \{/, () => byCount);
  if (patched === original) throw new Error("nanoid đã đổi, sửa lại miếng vá");
  writeFileSync(file, patched);
}
const { status } = spawnSync(`.\\gradlew.bat -I "${join(REPO, "scripts", "android-duong-dan-ngan.gradle")}" assembleRelease --no-daemon --max-workers=4 -PreactNativeArchitectures=arm64-v8a -Pexpo.useLegacyPackaging=true -Pandroid.enableBundleCompression=true`, { cwd: join(app, "android"), env, stdio: "inherit", shell: true });
for (const { file, original } of touched) writeFileSync(file, original);
if (status) process.exit(status);
mkdirSync(join(LAB, "apk"), { recursive: true });
copyFileSync(join(app, "android/app/build/outputs/apk/release/app-release.apk"), join(LAB, "apk", "thu.apk"));
