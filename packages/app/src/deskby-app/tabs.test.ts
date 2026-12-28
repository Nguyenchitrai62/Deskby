import { describe, expect, it } from "vitest";
import { formatBadgeCount } from "./badge-store";
import { deskbyText } from "./text";
import { deskbyFallbackTitle, partOfDay, resolveDeskbyPlace } from "./tabs";

describe("resolveDeskbyPlace", () => {
  it("nhận ra màn đầu của từng tab", () => {
    expect(resolveDeskbyPlace("/new", false)).toEqual({ tab: "chat", root: true });
    expect(resolveDeskbyPlace("/h/may/plugin/deskby/surface/deskby", false)).toEqual({
      tab: "rooms",
      root: true,
    });
    expect(resolveDeskbyPlace("/h/may/plugin/deskby/sidebar/lich", false)).toEqual({
      tab: "schedule",
      root: true,
    });
  });

  it("vào sâu hơn vẫn còn thanh tab", () => {
    expect(resolveDeskbyPlace("/h/may/workspace/wks_1", false)).toEqual({
      tab: "chat",
      root: false,
    });
    expect(resolveDeskbyPlace("/h/may/plugin/deskby/surface/deskby", true)).toEqual({
      tab: "rooms",
      root: false,
    });
    expect(resolveDeskbyPlace("/h/may/plugin/deskby/surface/moi", false)).toEqual({
      tab: "news",
      root: true,
    });
    expect(resolveDeskbyPlace("/h/may/plugin/deskby/surface/moi", true)).toEqual({
      tab: "news",
      root: false,
    });
  });

  it("màn khác thì không có thanh tab", () => {
    expect(resolveDeskbyPlace("/h/may/plugin/khac/surface/deskby", false)).toBeNull();
    expect(resolveDeskbyPlace("/settings", false)).toBeNull();
  });
});

describe("lời chào", () => {
  it("theo buổi trong ngày, không gọi tên", () => {
    expect([2, 8, 12, 15, 23].map(partOfDay)).toEqual([
      "evening",
      "morning",
      "noon",
      "afternoon",
      "evening",
    ]);
    expect(deskbyText("afternoon", "vi")).toBe("Chào buổi chiều");
    expect(deskbyText("afternoon", "en")).toBe("Good afternoon");
    expect(deskbyText("rooms", "fr")).toBe("Rooms");
  });
});

describe("deskbyFallbackTitle", () => {
  it("dùng tên màn của Deskby thay cho mã plugin khi máy chưa nối", () => {
    expect(deskbyFallbackTitle("deskby", "deskby", "vi")).toBe("Phòng");
    expect(deskbyFallbackTitle("deskby", "deskby", "en")).toBe("Rooms");
    expect(deskbyFallbackTitle("deskby", "lich", "vi")).toBe("Lịch");
    expect(deskbyFallbackTitle("deskby", "du-an", "en")).toBe("Projects");
    expect(deskbyFallbackTitle("deskby", "moi", "vi")).toBe("Thông báo");
    expect(deskbyFallbackTitle("deskby", "moi", "en")).toBe("Notifications");
    expect(deskbyFallbackTitle("deskby", undefined, "en")).toBe("Deskby");
    expect(deskbyFallbackTitle("other-plugin", "deskby", "vi")).toBeNull();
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
