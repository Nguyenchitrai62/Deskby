// Đổi luồng JSON của Claude Code thành từng bước để chủ xem agent của mình đã làm gì.
import { maskSecrets } from "./mask.mjs";

const MAX_OUTPUT = 2000;
const short = (text, max) => { const clean = maskSecrets(String(text ?? "")).trim(); return clean.length > max ? `${clean.slice(0, max)}\n…` : clean; };

/** Phần đáng đọc nhất của một lần gọi: lệnh, đường dẫn, chữ cần tìm. */
function detailOf(name, input = {}) {
  if (name === "Bash") return input.command;
  if (name === "Grep") return [input.pattern, input.path, input.glob].filter(Boolean).join("  ");
  if (name === "Glob") return [input.pattern, input.path].filter(Boolean).join("  ");
  return input.file_path ?? input.path ?? JSON.stringify(input);
}
const textOf = (content) => (typeof content === "string" ? content : Array.isArray(content) ? content.map((c) => c.text ?? "").join("\n") : "");

/** @returns {({ type: "text" | "tool" | "result", id?: string, tool?: string, detail?: string, text?: string, output?: string, failed?: boolean })[]} */
export function readSteps(event) {
  const blocks = Array.isArray(event?.message?.content) ? event.message.content : [];
  if (event?.type === "assistant") {
    return blocks.flatMap((b) => {
      if (b.type === "text" && b.text?.trim()) return [{ type: "text", text: short(b.text, MAX_OUTPUT) }];
      // Câu trả lời cuối đi qua công cụ này; nó đã hiện ở phần kết quả.
      if (b.type === "tool_use" && b.name !== "StructuredOutput") return [{ type: "tool", id: b.id, tool: b.name, detail: short(detailOf(b.name, b.input), 1000) }];
      return [];
    });
  }
  if (event?.type === "user") return blocks.filter((b) => b.type === "tool_result").map((b) => ({ type: "result", id: b.tool_use_id, output: short(textOf(b.content), MAX_OUTPUT), failed: !!b.is_error }));
  return [];
}
