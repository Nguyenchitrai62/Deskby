// Bọc chữ tiếng Việt viết cứng thành tr`...`: node tools/boc-chu.mjs client server/link.ts ... In ra chỗ nằm ngoài hàm để sửa tay.
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { files, strings } from "./chu-viet.mjs";

const root = fileURLToPath(new URL("../../plugins/paseo-office/", import.meta.url));
const quote = (s) => s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${").replace(/\n/g, "\\n");
for (const f of process.argv.slice(2).flatMap((p) => { const x = join(root, p); return statSync(x).isDirectory() ? files(x) : [x]; })) {
  if (/shared[\\/](en|text)\.ts$/.test(f)) continue;
  let text = readFileSync(f, "utf8");
  const edits = [];
  for (const { node, tagged, ts, line } of strings(f)) {
    if (tagged) continue;
    let inside = false;
    for (let p = node.parent; p; p = p.parent) if (ts.isFunctionLike(p)) inside = true;
    if (!inside) { console.log(`ngoài hàm ${relative(root, f)}:${line} ${node.getText().slice(0, 60)}`); continue; }
    if (ts.isTemplateExpression(node)) { edits.push([node.getStart(), node.getStart(), "tr"]); continue; }
    if (ts.isJsxText(node)) { const lead = /\n/.test(node.text.match(/^\s*/)[0]) ? node.text.match(/^\s*/)[0] : "", tail = /\n/.test(node.text.match(/\s*$/)[0]) ? node.text.match(/\s*$/)[0] : ""; edits.push([node.pos, node.end, `${lead}{tr\`${quote(node.text.slice(lead.length, node.text.length - tail.length))}\`}${tail}`]); continue; }
    const code = `tr\`${quote(node.text)}\``;
    edits.push([node.getStart(), node.getEnd(), ts.isJsxAttribute(node.parent) ? `{${code}}` : code]);
  }
  if (!edits.length) continue;
  edits.sort((a, b) => b[0] - a[0]);
  for (const [a, b, c] of edits) text = text.slice(0, a) + c + text.slice(b);
  if (!/import \{[^}]*\btr\b[^}]*\} from/.test(text)) {
    let to = relative(dirname(f), join(root, "shared", "text")).replaceAll("\\", "/"); if (!to.startsWith(".")) to = `./${to}`;
    const last = [...text.matchAll(/^import .*;\r?$/gm)].at(-1); const at = last ? last.index + last[0].length : 0;
    text = `${text.slice(0, at)}\nimport { tr } from "${to}";${text.slice(at)}`;
  }
  writeFileSync(f, text);
  console.log(relative(root, f), edits.length);
}
