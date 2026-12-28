import { EN } from "./en.ts";

let english = false;
/** Tiếng Việt thì để nguyên câu gốc trong mã, ngôn ngữ khác thì dùng bản tiếng Anh. */
export const setLocale = (locale: string): void => { english = !locale.toLowerCase().startsWith("vi"); };
export const isEnglish = (): boolean => english;

/** `{1|room|rooms}`: chọn chữ số ít hay số nhiều theo giá trị thứ 1. */
const fill = (text: string, values: readonly unknown[]) => text.replace(/\{(\d+)\|([^|}]*)\|([^}]*)\}/g, (_, i: string, one: string, many: string) => (Number(values[Number(i)]) === 1 ? one : many)).replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)] ?? ""));

/** Mọi chữ người dùng thấy đều viết dạng tr`Chào ${tên}`. Câu tiếng Việt là khoá, bản tiếng Anh nằm ở en.ts. */
export function tr(parts: TemplateStringsArray, ...values: unknown[]): string {
  const key = parts.reduce((all, part, i) => (i ? `${all}{${i - 1}}${part}` : part), "");
  return fill(english ? (EN[key] ?? key) : key, values);
}

const special = /[.*+?^${}()|[\]\\]/g;
let patterns: { match: RegExp; to: string }[] | null = null;
/** Câu do server Deskby gửi về đã ghép sẵn tên người, tên phòng: dò xem nó theo mẫu nào rồi dịch. */
export function trText(text: string): string {
  if (!english || !text) return text;
  if (EN[text] !== undefined) return EN[text];
  // Mẫu càng nhiều chữ cố định càng thử trước, kẻo "Agent của {0}" nuốt mất "Agent của {0} đã vào phòng.".
  const fixed = (k: string) => k.replace(/\{\d\}/g, "").length;
  patterns ??= Object.entries(EN).sort(([a], [b]) => fixed(b) - fixed(a)).filter(([k]) => /\{\d\}/.test(k) && k.replace(/\{\d\}/g, "").trim().length > 5).map(([k, to]) => ({ to, match: new RegExp(`^${k.split(/\{\d\}/).map((p) => p.replace(special, "\\$&")).join("([\\s\\S]*?)")}$`) }));
  for (const { match, to } of patterns) { const m = match.exec(text); if (m) return fill(to, m.slice(1)); }
  return text;
}
