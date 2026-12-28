import { expect, it } from "vitest";
import { unquotePath } from "./unquote-path";

it("drops the quotes of a copied Windows path and leaves other text alone", () => {
  expect(unquotePath(' "F:\\Source code\\app" ')).toBe("F:\\Source code\\app");
  expect(unquotePath('"F:\\app')).toBe("F:\\app");
  expect(unquotePath("/home/an/it's here")).toBe("/home/an/it's here");
});
