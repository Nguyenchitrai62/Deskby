import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

/**
 * Hiện Markdown ngay lúc gõ trong ô chat. Chỉ tô dáng, không đổi chữ: nội dung gửi đi đúng từng ký tự
 * như đã gõ, nên con trỏ, hoàn tác và bộ gõ tiếng Việt không bị ảnh hưởng.
 * Dấu như `**` ẩn đi khi con trỏ ở ngoài và hiện lại khi con trỏ chạm vào, để còn sửa được.
 */

/** Văn bản dài hơn mức này (thường là dán log) thì để chữ thường cho nhẹ. */
const MAX_SIZE = 40_000;

export interface MarkdownMark {
  /** Vị trí ký tự trong dòng. */
  from: number;
  to: number;
  kind: "bold" | "italic" | "strike" | "code" | "link" | "syntax" | "bullet" | "dot";
  /** Của `syntax`: con trỏ nằm trong khoảng này thì dấu hiện ra. */
  shownIn?: readonly [from: number, to: number];
}

export interface MarkdownLine {
  kind: "text" | "item" | "heading" | "quote" | "fence" | "codeblock";
  marks: MarkdownMark[];
}

// Mã đứng trước để `**` nằm trong mã không bị hiểu là chữ đậm.
const INLINE =
  /(`+)(?=\S)(.+?)\1|(\*\*|__)(?=\S)(.+?)(?<=\S)\3|(~~)(?=\S)(.+?)(?<=\S)\5|(?<![\w*])(\*)(?=[^\s*])([^*]+?)(?<=\S)\7(?![\w*])|(?<!\w)(_)(?=[^\s_])([^_]+?)(?<=\S)\9(?!\w)|(https?:\/\/[^\s<>]+[^\s<>.,;:!?)])/g;

const KIND_OF: Record<string, MarkdownMark["kind"]> = {
  "`": "code",
  "**": "bold",
  __: "bold",
  "~~": "strike",
};

function inlineMarks(text: string, start: number): MarkdownMark[] {
  const marks: MarkdownMark[] = [];
  for (const match of text.matchAll(INLINE)) {
    const at = start + match.index;
    const end = at + match[0].length;
    if (match[11]) {
      marks.push({ from: at, to: end, kind: "link" });
      continue;
    }
    const fence = match[1] ?? match[3] ?? match[5] ?? match[7] ?? match[9] ?? "";
    const kind = KIND_OF[fence[0] === "`" ? "`" : fence] ?? "italic";
    marks.push({ from: at, to: end, kind });
    const shownIn = [at, end] as const;
    marks.push({ from: at, to: at + fence.length, kind: "syntax", shownIn });
    marks.push({ from: end - fence.length, to: end, kind: "syntax", shownIn });
  }
  return marks;
}

export function readMarkdown(lines: readonly string[]): MarkdownLine[] {
  let fence: string | null = null;
  return lines.map((text) => {
    const edge = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    if (fence !== null) {
      const closes = edge !== undefined && edge[0] === fence[0] && edge.length >= fence.length;
      if (closes) fence = null;
      return { kind: closes ? "fence" : "codeblock", marks: [] };
    }
    if (edge !== undefined) {
      fence = edge;
      return { kind: "fence", marks: [] };
    }
    const lead = /^(\s*)(#{1,6} |> ?|[-*+] |\d{1,3}[.)] )/.exec(text);
    if (!lead) return { kind: "text", marks: inlineMarks(text, 0) };
    const [whole, indent, sign] = lead;
    const at = { from: indent.length, to: whole.length };
    const rest = inlineMarks(text.slice(whole.length), whole.length);
    if (/^\d/.test(sign)) return { kind: "item", marks: [{ ...at, kind: "bullet" }, ...rest] };
    if (/^[-*+]/.test(sign)) {
      // Chỉ bọc riêng ký tự `-`/`*`/`+`, để dấu cách phía sau nằm ngoài `.md-dot`: con trỏ sau `- `
      // nằm trong text node thường nên chữ đang gõ (kể cả IME tiếng Việt) không bị trong suốt.
      const dot: MarkdownMark = { from: indent.length, to: indent.length + 1, kind: "dot" };
      return { kind: "item", marks: [dot, ...rest] };
    }
    const opening: MarkdownMark = { ...at, kind: "syntax", shownIn: [0, whole.length] };
    return { kind: sign.startsWith("#") ? "heading" : "quote", marks: [opening, ...rest] };
  });
}

/** Chữ của một dòng; mỗi viên file hay lệnh chiếm đúng một vị trí. */
const lineText = (line: Node) => line.textBetween(0, line.content.size, undefined, "\ufffc");

/** Lớp CSS của một dấu, tuỳ con trỏ (vị trí trong dòng) có đang chạm vào nó không. */
export function markClass(mark: MarkdownMark, caret: number): string {
  const [from, to] = mark.shownIn ?? [mark.from, mark.to];
  const touched = caret >= from && caret <= to;
  if (mark.kind === "syntax" && !touched) return "md-hidden";
  if (mark.kind === "dot" && touched) return "md-syntax";
  if (mark.kind === "code" && !touched) return "md-code md-pill";
  return `md-${mark.kind}`;
}

function decorate({ doc, selection }: EditorState): DecorationSet {
  if (doc.content.size > MAX_SIZE) return DecorationSet.empty;
  const nodes: { node: Node; at: number }[] = [];
  doc.forEach((node, at) => nodes.push({ node, at }));
  const decorations: Decoration[] = [];
  readMarkdown(nodes.map(({ node }) => lineText(node))).forEach((line, index) => {
    const { node, at } = nodes[index]!;
    if (line.kind !== "text") {
      decorations.push(Decoration.node(at, at + node.nodeSize, { class: `md-${line.kind}` }));
    }
    for (const mark of line.marks) {
      decorations.push(
        Decoration.inline(at + 1 + mark.from, at + 1 + mark.to, {
          class: markClass(mark, selection.head - at - 1),
        }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

const key = new PluginKey<DecorationSet>("deskbyMarkdown");

export const MarkdownInput = Extension.create({
  name: "deskbyMarkdown",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: {
          init: (_, state) => decorate(state),
          apply: (transaction, current, before, state) =>
            transaction.docChanged || before.selection.head !== state.selection.head
              ? decorate(state)
              : current,
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ];
  },
});

/** Dấu mở đầu của mục kế tiếp; rỗng: mục này chưa có chữ nên thôi danh sách; null: không phải danh sách. */
export function nextBullet(line: string): string | null {
  const found = /^(\s*)(?:([-*+])|(\d{1,3})([.)])) (.*)$/s.exec(line);
  if (!found) return null;
  const [, indent, sign, number, dot, rest] = found;
  if (!rest!.trim()) return "";
  return `${indent}${sign ?? `${Number(number) + 1}${dot}`} `;
}

/** Xuống dòng ở cuối một mục danh sách thì viết sẵn dấu mục kế; mục còn trống thì xoá dấu đi. */
export function continueList(view: EditorView): boolean {
  const { selection, doc, tr } = view.state;
  const { $from } = selection;
  if (!selection.empty || $from.depth !== 1 || $from.parentOffset !== $from.parent.content.size) {
    return false;
  }
  const lines: string[] = [];
  doc.forEach((node, _at, index) => {
    if (index <= $from.index(0)) lines.push(lineText(node));
  });
  const bullet = nextBullet(lines.at(-1) ?? "");
  if (bullet === null || readMarkdown(lines).at(-1)?.kind === "codeblock") return false;
  if (bullet === "") {
    view.dispatch(tr.delete($from.start(), $from.end()).scrollIntoView());
    return true;
  }
  const next = tr.split($from.pos).insertText(bullet, $from.pos + 2);
  next.setSelection(TextSelection.create(next.doc, $from.pos + 2 + bullet.length));
  view.dispatch(next.scrollIntoView());
  return true;
}

const soft = (percent: number) => `color-mix(in srgb, currentColor ${percent}%, transparent)`;
const MONO = "ui-monospace, 'Cascadia Code', Consolas, 'Courier New', monospace";

/** `scope`: lớp của ô nhập. */
export const markdownInputStyles = (scope: string) => `
.${scope} .md-bold, .${scope} .md-heading { font-weight: 650; }
.${scope} .md-italic { font-style: italic; }
.${scope} .md-strike { text-decoration: line-through; }
.${scope} .md-link { text-decoration: underline; text-underline-offset: 2px; }
.${scope} .md-code { font-family: ${MONO} !important; font-size: .92em; background: ${soft(10)}; border-radius: 4px; padding: 1px 0; }
.${scope} .md-pill { padding: 1px 5px; }
.${scope} .md-syntax { opacity: .45; font-weight: 400; }
.${scope} .md-hidden { display: none; }
.${scope} p.md-heading { font-size: 1.12em; }
.${scope} p.md-item { padding-left: 1em; text-indent: -1em; }
.${scope} .md-dot { position: relative; padding-right: .33em; -webkit-text-fill-color: transparent; }
.${scope} .md-dot::before { content: "•"; position: absolute; left: 0; text-indent: 0; -webkit-text-fill-color: currentColor; }
.${scope} .md-bullet { opacity: .7; font-weight: 650; }
.${scope} p.md-quote { border-left: 3px solid ${soft(30)}; padding-left: 9px; opacity: .85; }
.${scope} p.md-codeblock, .${scope} p.md-fence { font-family: ${MONO} !important; font-size: .92em; background: ${soft(8)}; padding: 0 10px; }
.${scope} p.md-fence { color: ${soft(55)}; background: ${soft(15)}; }
`;
