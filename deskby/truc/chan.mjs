// Chốt chặn của phiên trực, chạy trước mỗi lần agent dùng công cụ. Tin từ người khác không thể khiến agent làm quá các việc dưới đây.
import { realpathSync } from "node:fs";
import { basename, dirname, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = realpathSync.native(fileURLToPath(new URL(".", import.meta.url)));
const READABLE = /^(tri-thuc([\\/].*)?|viec\.md|tra-loi\.json|CLAUDE\.md)$/i;
const WAIT = /^\s*node cho-viec\.mjs\s*$/;

function inside(path) {
  let full = resolve(HERE, path);
  try { full = realpathSync.native(full); } catch { try { full = resolve(realpathSync.native(dirname(full)), basename(full)); } catch { /* thư mục chưa có */ } }
  const rel = relative(HERE, full);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : null;
}

export function allowed(tool, input = {}) {
  if (tool === "Read") return READABLE.test(inside(input.file_path ?? "") ?? "");
  if (tool === "Grep" || tool === "Glob") return /^tri-thuc([\\/].*)?$/i.test(inside(input.path ?? "") ?? "") && !/\.\.|^[\\/]|^[a-z]:/i.test(tool === "Glob" ? input.pattern ?? "" : input.glob ?? "");
  if (tool === "Write") return inside(input.file_path ?? "") === "tra-loi.json";
  if (tool === "Bash" || tool === "PowerShell") return WAIT.test(input.command ?? "") && input.run_in_background === true && !input.dangerouslyDisableSandbox;
  // Công cụ của chính ứng dụng để hiện tiến độ, không chạm tới máy hay mạng.
  return tool === "ToolSearch" || /^mcp__ccd_turn__(update_plan|wrap_up)$/.test(tool);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let text = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) text += chunk;
  let ok = false;
  try { const { tool_name, tool_input } = JSON.parse(text); ok = allowed(tool_name, tool_input); } catch { /* không đọc được thì chặn */ }
  if (!ok) {
    console.error("Phiên trực chỉ được đọc tri-thuc và viec.md, viết tra-loi.json, và chạy nền: node cho-viec.mjs. Việc cần hơn thế thì trả lời kind = owner.");
    process.exit(2);
  }
}
