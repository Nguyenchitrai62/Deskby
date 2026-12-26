import { describe, expect, it } from "vitest";
import { mergeResources } from "./merge-resources";
import { en } from "./resources/en";
import { vi } from "./resources/vi";
import { viMore } from "./resources/vi-more";

function flatten(value: object, prefix = ""): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, child]) =>
      typeof child === "string"
        ? [[prefix + key, child]]
        : Object.entries(flatten(child as object, `${prefix}${key}.`)),
    ),
  );
}
const variables = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort().join();

describe("tiếng Việt", () => {
  const source = flatten(en);
  const target = flatten(mergeResources(viMore, vi));

  it("không có khoá thừa, và giữ đủ biến của câu gốc", () => {
    expect(Object.keys(target).filter((key) => !(key in source))).toEqual([]);
    expect(
      Object.keys(target).filter((key) => variables(target[key]) !== variables(source[key])),
    ).toEqual([]);
  });

  it("đủ mọi câu, để đổi sang tiếng Việt không còn chỗ nào hiện tiếng Anh", () => {
    expect(Object.keys(source).filter((key) => !(key in target))).toEqual([]);
  });
});
