// Điều khiển điện thoại Android ảo trong WSL "office-android".
// Dùng lẻ: node tools/lab/android.mjs shot ten | install file.apk | text | tap "chữ" | shell ...
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { LAB, sleep } from "./common.mjs";

const ADB = "/opt/sdk/platform-tools/adb";
export const adb = (args, options = {}) => execFileSync("wsl.exe", ["-d", "office-android", "-u", "root", "--", ADB, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], ...options });
export const shell = (command) => adb(["shell", command]).replace(/\r/g, "");
export const wslPath = (file) => `/mnt/${file[0].toLowerCase()}${file.slice(2).replaceAll("\\", "/")}`;
export const install = (file) => adb(["install", "-r", wslPath(file)]);

export function shot(name) {
  const dir = join(LAB, "anh");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `and-${name}.png`), adb(["exec-out", "screencap", "-p"], { encoding: "buffer" }));
}

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#10;/g, "\n").replace(/&amp;/g, "&");
/** Mọi chữ đang hiện, kèm tâm của ô chứa nó. */
export function nodes() {
  const xml = shell("uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; cat /sdcard/ui.xml");
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const get = (k) => unescape(new RegExp(` ${k}="([^"]*)"`).exec(n)?.[1] ?? "");
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(get("bounds")) ?? [];
    return { text: get("text") || get("content-desc"), cls: get("class"), x: (Number(b[1]) + Number(b[3])) / 2, y: (Number(b[2]) + Number(b[4])) / 2 };
  }).filter((n) => n.text || /EditText/.test(n.cls));
}
export const text = () => [...new Set(nodes().map((n) => n.text))].filter(Boolean).join(" | ");
export async function tap(label, { wait = 8000, exact = false } = {}) {
  for (const t0 = Date.now(); ;) {
    const hit = nodes().filter((n) => (exact ? n.text === label : n.text.toLowerCase().includes(label.toLowerCase()))).at(-1);
    if (hit) { shell(`input tap ${Math.round(hit.x)} ${Math.round(hit.y)}`); await sleep(900); return true; }
    if (Date.now() - t0 > wait) { console.log("không thấy:", label); return false; }
    await sleep(600);
  }
}
export async function see(label, wait = 15000) {
  for (const t0 = Date.now(); Date.now() - t0 < wait; await sleep(700)) if (nodes().some((n) => n.text.includes(label))) return true;
  return false;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [verb, ...rest] = process.argv.slice(2);
  if (verb === "shot") shot(rest[0]);
  else if (verb === "install") console.log(install(rest[0]).trim());
  else if (verb === "text") console.log(text());
  else if (verb === "tap") console.log(await tap(rest[0]));
  else console.log(shell(rest.join(" ")));
}
