import { describe, expect, it } from "vitest";
import { formatBadgeCount } from "./badge-store";
import { officeText } from "./text";
import { givenName, officeFallbackTitle, partOfDay, resolveOfficePlace } from "./tabs";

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
      tab: "news",
      root: true,
    });
    expect(resolveOfficePlace("/h/may/plugin/paseo-office/surface/moi", true)).toEqual({
      tab: "news",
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

describe("officeFallbackTitle", () => {
  it("dùng tên màn của Deskby thay cho mã plugin khi máy chưa nối", () => {
    expect(officeFallbackTitle("paseo-office", "office", "vi")).toBe("Phòng");
    expect(officeFallbackTitle("paseo-office", "office", "en")).toBe("Rooms");
    expect(officeFallbackTitle("paseo-office", "lich", "vi")).toBe("Lịch");
    expect(officeFallbackTitle("paseo-office", "du-an", "en")).toBe("Projects");
    expect(officeFallbackTitle("paseo-office", "moi", "vi")).toBe("Thông báo");
    expect(officeFallbackTitle("paseo-office", "moi", "en")).toBe("Notifications");
    expect(officeFallbackTitle("paseo-office", undefined, "en")).toBe("Deskby");
    expect(officeFallbackTitle("other-plugin", "office", "vi")).toBeNull();
  });
});

describe("formatBadgeCount", () => {
  it("hiển thị số từ 1 đến 99 và 99+ khi vượt quá", () => {
    expect(formatBadgeCount(0)).toBe("");
    expect(formatBadgeCount(-3)).toBe("");
    expect(formatBadgeCount(1)).toBe("1");
    expect(formatBadgeCount(99)).toBe("99");
    expect(formatBadgeCount(100)).toBe("99+");
    expect(formatBadgeCount(250)).toBe("99+");
  });
});
