// Liệt kê chữ tiếng Việt còn viết cứng trong tiện ích, chưa qua tr`...`: node tools/chu-viet.mjs [thư mục hoặc file...]
import { createRequire } from "node:module";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../plugins/paseo-office/", import.meta.url));
const ts = createRequire(import.meta.url)("typescript");
export const VIET = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ]/;
export function* strings(file) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out = [];
  const walk = (node) => {
    const tagged = node.parent && ts.isTaggedTemplateExpression(node.parent) && node.parent.tag.getText() === "tr";
    if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
      const text = node.getText();
      const raw = ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join("\u0000") : node.text;
      if (VIET.test(raw)) out.push({ file, node, tagged, raw, text, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, ts, source });
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  yield* out;
}
export const files = (dir) => readdirSync(dir).flatMap((n) => { const f = join(dir, n); return statSync(f).isDirectory() ? (n === "node_modules" ? [] : files(f)) : /\.tsx?$/.test(n) && !n.endsWith(".d.ts") ? [f] : []; });
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = (process.argv.length > 2 ? process.argv.slice(2) : ["client", "shared", "server", "index.client.tsx"]).flatMap((p) => { const f = join(root, p); return statSync(f).isDirectory() ? files(f) : [f]; });
  let n = 0;
  for (const f of list) for (const s of strings(f)) if (!s.tagged) { n++; console.log(`${f.slice(root.length)}:${s.line} ${s.text.replace(/\s+/g, " ").slice(0, 200)}`); }
  console.log(n, "chuỗi");
}
