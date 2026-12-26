import { describe, expect, it } from "vitest";
import { officeText } from "./text";
import { givenName, partOfDay, resolveOfficePlace } from "./tabs";

describe("resolveOfficePlace", () => {
  it("nhận ra màn đầu của từng tab", () => {
    expect(resolveOfficePlace("/new", false)).toEqual({ tab: "chat", root: true });
    expect(resolveOfficePlace("/h/may/plugin/paseo-office/surface/office", false)).toEqual({
      tab: "rooms",
      root: true,
    });
    expect(resolveOfficePlace("/h/may/plugin/paseo-office/sidebar/lich", false)).toEqual({
      tab: "schedule",
      root: true,
    });
  });

  it("vào sâu hơn vẫn còn thanh tab", () => {
    expect(resolveOfficePlace("/h/may/workspace/wks_1", false)).toEqual({
      tab: "chat",
      root: false,
    });
    expect(resolveOfficePlace("/h/may/plugin/paseo-office/surface/office", true)).toEqual({
      tab: "rooms",
      root: false,
    });
    expect(resolveOfficePlace("/h/may/plugin/paseo-office/surface/moi", false)).toEqual({
      tab: null,
      root: false,
    });
  });

  it("màn khác thì không có thanh tab", () => {
    expect(resolveOfficePlace("/h/may/plugin/khac/surface/office", false)).toBeNull();
    expect(resolveOfficePlace("/settings", false)).toBeNull();
  });
});

describe("lời chào", () => {
  it("gọi bằng tên, theo buổi trong ngày và ngôn ngữ đang chọn", () => {
    expect(givenName(" Nguyễn Chí  Trai ")).toBe("Trai");
    expect([2, 8, 12, 15, 23].map(partOfDay)).toEqual([
      "evening",
      "morning",
      "noon",
      "afternoon",
      "evening",
    ]);
    expect(officeText("afternoon", "vi")).toBe("Chào buổi chiều");
    expect(officeText("afternoon", "en")).toBe("Good afternoon");
    expect(officeText("rooms", "fr")).toBe("Rooms");
  });
});
