/** Tách tin nhắn người viết thành khối mã và đoạn chữ, kèm định dạng trong dòng (đậm, nghiêng, gạch, mã, tên agent, link). */

export type HumanBlock = { kind: "code" | "text"; text: string };

export type InlineSpan =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "mention"; text: string }
  | { kind: "link"; text: string }
  | { kind: "bold"; children: InlineSpan[] }
  | { kind: "italic"; children: InlineSpan[] }
  | { kind: "strike"; children: InlineSpan[] };

const CODE_BLOCK = /```[^\n`]*\n([\s\S]*?)\n?```\n?/g;

/** Mã và link đứng trước để ký tự `*`, `_`, `~` bên trong không bị hiểu nhầm thành định dạng. */
const INLINE =
  /`([^`\n]+)`|(https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}])|(@agent-[a-z0-9_]+)|\*\*(?=\S)((?:[^*\n]|\*(?!\*))+?)(?<=\S)\*\*|(?<![\p{L}\p{N}_])__(?=\S)([^_\n]+?)(?<=\S)__(?![\p{L}\p{N}_])|~~(?=\S)([^~\n]+?)(?<=\S)~~|(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\p{L}\p{N}*])/giu;

export function parseHumanBlocks(text: string): HumanBlock[] {
  const blocks: HumanBlock[] = [];
  text.split(CODE_BLOCK).forEach((chunk, i) => {
    const part = i % 2 ? chunk : chunk.replace(/\n$/, "");
    if (!part) return;
    blocks.push({ kind: i % 2 ? "code" : "text", text: part });
  });
  return blocks;
}

export function parseInline(text: string, depth = 0): InlineSpan[] {
  const spans: InlineSpan[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const idx = m.index ?? 0;
    if (idx > last) spans.push({ kind: "text", text: text.slice(last, idx) });
    if (m[1] !== undefined) spans.push({ kind: "code", text: m[1] });
    else if (m[2] !== undefined) spans.push({ kind: "link", text: m[2] });
    else if (m[3] !== undefined) spans.push({ kind: "mention", text: m[3] });
    else if (m[4] !== undefined || m[5] !== undefined) {
      const inner = m[4] ?? m[5]!;
      spans.push({ kind: "bold", children: depth < 2 ? parseInline(inner, depth + 1) : [{ kind: "text", text: inner }] });
    } else if (m[6] !== undefined) {
      spans.push({ kind: "strike", children: depth < 2 ? parseInline(m[6], depth + 1) : [{ kind: "text", text: m[6] }] });
    } else if (m[7] !== undefined) {
      spans.push({ kind: "italic", children: depth < 2 ? parseInline(m[7], depth + 1) : [{ kind: "text", text: m[7] }] });
    }
    last = idx + m[0].length;
  }
  if (last < text.length) spans.push({ kind: "text", text: text.slice(last) });
  return spans;
}
