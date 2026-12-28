import { expect, it } from "vitest";
import { nextBullet, readMarkdown } from "./markdown-input.web";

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
    "text",
    "text",
    "fence",
    "codeblock",
    "fence",
    "text",
  ]);
  expect(readMarkdown(["- một"])[0]!.marks).toEqual([{ from: 0, to: 2, kind: "bullet" }]);
  expect(readMarkdown(["```", "**a**"])[1]!.marks).toEqual([]);
});

it("nối tiếp danh sách khi xuống dòng", () => {
  expect(nextBullet("- một")).toBe("- ");
  expect(nextBullet("  9. chín")).toBe("  10. ");
  expect(nextBullet("- ")).toBe("");
  expect(nextBullet("một - hai")).toBeNull();
});
