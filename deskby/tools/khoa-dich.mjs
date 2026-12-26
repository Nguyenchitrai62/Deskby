// Mọi khoá tr`...` trong tiện ích; dùng cho test và để tìm câu chưa dịch: node tools/khoa-dich.mjs
import { join } from "node:path";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { files } from "./chu-viet.mjs";

const root = fileURLToPath(new URL("../../plugins/paseo-office/", import.meta.url));
const ts = createRequire(import.meta.url)("typescript");
export function keys() {
  const found = new Set();
  for (const f of [...["client", "shared", "server"].flatMap((d) => files(join(root, d))), join(root, "index.client.tsx"), join(root, "index.server.ts")]) {
    const source = ts.createSourceFile(f, readFileSync(f, "utf8"), 99, true, f.endsWith("x") ? 4 : 3);
    const walk = (n) => {
      if (ts.isTaggedTemplateExpression(n) && n.tag.getText() === "tr") found.add(ts.isNoSubstitutionTemplateLiteral(n.template) ? n.template.text : n.template.head.text + n.template.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(""));
      ts.forEachChild(n, walk);
    };
    walk(source);
  }
  return [...found];
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(keys().join("\n"));
