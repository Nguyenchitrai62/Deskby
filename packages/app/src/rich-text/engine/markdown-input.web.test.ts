import { expect, it } from "vitest";
import { markClass, nextBullet, readMarkdown } from "./markdown-input.web";

const shown = (text: string) =>
  readMarkdown([text])[0]!
    .marks.filter(({ kind }) => kind !== "syntax")
    .map(({ from, to, kind }) => [kind, text.slice(from, to)]);

it("nhận chữ đậm, nghiêng, gạch, mã và link", () => {
  expect(shown("xem **bản mới** và `npm test`, *gấp* ~~bỏ~~ https://a.vn/x.")).toEqual([
    ["bold", "**bản mới**"],
    ["code", "`npm test`"],
    ["italic", "*gấp*"],
    ["strike", "~~bỏ~~"],
    ["link", "https://a.vn/x"],
  ]);
});

it("không tô nhầm tên biến, phép nhân, hay dấu sao trong mã", () => {
  expect(shown("doc_file_name = a * b * c")).toEqual([]);
  expect(shown("`**không đậm**`")).toEqual([["code", "`**không đậm**`"]]);
});

it("nhận tiêu đề, trích dẫn, danh sách và khối mã", () => {
  const lines = ["# Việc", "> trích", "- một", "2. hai", "```ts", "**mã**", "```", "xong"];
  expect(readMarkdown(lines).map(({ kind }) => kind)).toEqual([
    "heading",
    "quote",
    "item",
    "item",
    "fence",
    "codeblock",
    "fence",
    "text",
  ]);
  expect(readMarkdown(["- một"])[0]!.marks).toEqual([{ from: 0, to: 1, kind: "dot" }]);
  expect(readMarkdown(["2. hai"])[0]!.marks).toEqual([{ from: 0, to: 3, kind: "bullet" }]);
  expect(readMarkdown(["```", "**a**"])[1]!.marks).toEqual([]);
});

it("ẩn dấu khi con trỏ ở ngoài, hiện lại khi con trỏ chạm vào", () => {
  const classes = (text: string, caret: number) =>
    readMarkdown([text])[0]!.marks.map((mark) => markClass(mark, caret));
  expect(classes("a **b** c", 0)).toEqual(["md-bold", "md-hidden", "md-hidden"]);
  expect(classes("a **b** c", 7)).toEqual(["md-bold", "md-syntax", "md-syntax"]);
  expect(classes("a **b** c", 8)).toEqual(["md-bold", "md-hidden", "md-hidden"]);
  expect(classes("`x` y", 5)).toEqual(["md-code md-pill", "md-hidden", "md-hidden"]);
  expect(classes("# Việc", 2)).toEqual(["md-syntax"]);
  expect(classes("# Việc", 3)).toEqual(["md-hidden"]);
  // Con trỏ ở sau `- ` nằm ngoài dấu gạch (chấm tròn hiện, chữ gõ không lọt vào `.md-dot`);
  // chạm trực tiếp vào `-` thì hiện lại dấu `-` thường để không làm chữ bị trong suốt.
  expect(classes("- ", 2)).toEqual(["md-dot"]);
  expect(classes("- một", 2)).toEqual(["md-dot"]);
  expect(classes("- một", 1)).toEqual(["md-syntax"]);
  expect(classes("- một", 0)).toEqual(["md-syntax"]);
  // Con trỏ ở dòng khác cho vị trí âm hoặc quá cuối dòng.
  expect(classes("**b**", -4)).toEqual(["md-bold", "md-hidden", "md-hidden"]);
});

it("nối tiếp danh sách khi xuống dòng", () => {
  expect(nextBullet("- một")).toBe("- ");
  expect(nextBullet("  9. chín")).toBe("  10. ");
  expect(nextBullet("- ")).toBe("");
  expect(nextBullet("một - hai")).toBeNull();
});
