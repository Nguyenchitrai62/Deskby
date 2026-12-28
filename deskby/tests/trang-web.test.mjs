import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { EN, pickLanguage, setLanguage, tr, trText } from "../public/chu.js";

const ts = createRequire(import.meta.url)("typescript");
const VIETNAMESE = /[À-ỹ]/;
const parse = (file) => ts.createSourceFile(file, readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const visit = (node, fn) => { fn(node); ts.forEachChild(node, (n) => visit(n, fn)); };
const keyOf = (t) => (ts.isNoSubstitutionTemplateLiteral(t) ? t.text : t.head.text + t.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(""));

test("trang web: câu tiếng Việt nào cũng qua hàm dịch và có bản tiếng Anh", () => {
  const bare = [], missing = [];
  visit(parse("public/app.js"), (n) => {
    if (ts.isTaggedTemplateExpression(n) && n.tag.getText() === "tr") { if (!Object.hasOwn(EN, keyOf(n.template))) missing.push(keyOf(n.template)); return; }
    const tagged = ts.isTaggedTemplateExpression(n.parent ?? n) && n.parent !== undefined;
    if ((ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)) && !tagged && VIETNAMESE.test(ts.isTemplateExpression(n) ? keyOf(n) : n.text) && n.text !== "Tiếng Việt") bare.push(n.getText());
  });
  assert.deepEqual(bare, [], "câu viết cứng, bọc bằng tr`...`");
  assert.deepEqual(missing, [], "thêm bản tiếng Anh vào public/chu.js");
  assert.doesNotMatch(readFileSync(new URL("../public/index.html", import.meta.url), "utf8"), VIETNAMESE);
});

/** Mọi câu một biểu thức có thể ra: thay phần động bằng X, rẽ nhánh thì lấy cả hai, biến thì lần về chỗ gán. */
function outcomes(node, source) {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return outcomes(node.expression, source);
  if (ts.isConditionalExpression(node)) return [...outcomes(node.whenTrue, source), ...outcomes(node.whenFalse, source)];
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.BarBarToken) return outcomes(node.right, source);
  if (ts.isTemplateExpression(node)) return node.templateSpans.reduce((all, s) => all.flatMap((a) => outcomes(s.expression, source).map((x) => a + x + s.literal.text)), [node.head.text]);
  if (ts.isIdentifier(node)) {
    // Cách vào phòng được truyền qua tham số `how` của #enter.
    if (node.text === "how") { const all = []; visit(source, (n) => { if (ts.isCallExpression(n) && n.expression.getText().endsWith(".#enter")) all.push(...outcomes(n.arguments[2], source)); }); return all; }
    for (let up = node.parent; up; up = up.parent) {
      if (!ts.isBlock(up)) continue;
      for (const line of up.statements) if (ts.isVariableStatement(line)) for (const d of line.declarationList.declarations) if (d.name.getText() === node.text && d.initializer) return outcomes(d.initializer, source);
    }
  }
  return ["X"];
}

test("câu server gửi cho trang web đều dịch được sang tiếng Anh", () => {
  const said = new Set();
  const add = (node, source) => node && outcomes(node, source).filter((s) => VIETNAMESE.test(s)).forEach((s) => said.add(s));
  for (const file of ["lib/deskby.mjs", "lib/assistant.mjs", "server.mjs"]) {
    const source = parse(file);
    visit(source, (n) => {
      if (ts.isNewExpression(n) && n.expression.getText() === "DeskbyError") add(n.arguments[1], source);
      if (ts.isPropertyAssignment(n) && ["reason", "error"].includes(n.name.getText())) add(n.initializer, source);
      if (ts.isReturnStatement(n) && file.endsWith("assistant.mjs") && n.expression) add(n.expression, source);
      if (!ts.isCallExpression(n)) return;
      const name = n.expression.getText();
      if (name === "check") add(n.arguments[3], source);
      if (name === "slow") add(n.arguments[1], source);
      if (name === "this.#say") add(n.arguments[3], source);
      if (name === "this.#notify") add(n.arguments[2], source);
      if (["this.#kill", "this.#toOwner"].includes(name)) add(n.arguments[1], source);
      if (name === "this.db.run" && n.arguments[0].getText().includes("messages SET text")) add(n.arguments[1], source);
    });
  }
  assert.ok(said.size > 90, `chỉ thấy ${said.size} câu, cách dò có thể đã lạc`);
  setLanguage("en");
  assert.deepEqual([...said].filter((s) => VIETNAMESE.test(trText(s))), [], "thêm bản tiếng Anh vào public/chu.js");
  setLanguage("vi");
});

test("ngôn ngữ mặc định theo trình duyệt, đã chọn thì theo lựa chọn", () => {
  assert.equal(pickLanguage(null, "vi-VN"), "vi");
  assert.equal(pickLanguage(null, "en-US"), "en");
  assert.equal(pickLanguage(null, "ja"), "en");
  assert.equal(pickLanguage(null, undefined), "en");
  assert.equal(pickLanguage("vi", "en-US"), "vi");
  assert.equal(pickLanguage("en", "vi"), "en");
});

test("câu ghép dịch cả phần bên trong, tên người và tên phòng giữ nguyên", () => {
  setLanguage("en");
  assert.equal(trText("Agent của Lê Văn Bình đã chết (hết quota Claude, dự kiến dậy lúc 14:00). Đã ghi tin cho Lê Văn Bình trên Deskby (chưa nối Slack)."), "Lê Văn Bình's agent is down (Claude quota used up, expected back at 14:00). Noted for Lê Văn Bình in Deskby (Slack not connected).");
  assert.equal(trText("Agent của bạn đã chết (đã dùng đủ 20 lượt hôm nay).\nTú nhắn trong phòng \"Phòng mới\":\n> xem giúp"), "Your agent is down (used all 20 runs for today).\nTú wrote in \"Phòng mới\":\n> xem giúp");
  assert.equal(trText("Tin của người dùng thì giữ nguyên"), "Tin của người dùng thì giữ nguyên");
  assert.equal(tr`Hôm nay đã tự xong ${1} việc.`, "Finished 1 request by itself today.");
  assert.equal(tr`Hôm nay đã tự xong ${3} việc.`, "Finished 3 requests by itself today.");
  setLanguage("vi");
  assert.equal(tr`Hôm nay đã tự xong ${3} việc.`, "Hôm nay đã tự xong 3 việc.");
});
