import { afterEach, expect, it } from "vitest";
import { i18n, loadLocale } from "@/i18n/i18next";
import { formatCompactTimeAgo, formatCompactTimeAgoAsProse, formatTimeAgo } from "@/utils/time";

afterEach(() => i18n.changeLanguage("en"));

it("thời gian nói đúng tiếng đang chọn", async () => {
  const now = new Date(2026, 11, 28, 16, 0);
  const at = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  expect(formatTimeAgo(at(5), now)).toBe("5m ago");
  await loadLocale("vi");
  await i18n.changeLanguage("vi");
  expect([0, 5, 150, 60 * 24 * 3, 60 * 24 * 30].map((m) => formatTimeAgo(at(m), now))).toEqual([
    "vừa xong",
    "5 phút trước",
    "2 giờ trước",
    "3 ngày trước",
    "28/11",
  ]);
  expect(formatCompactTimeAgo(at(150), now)).toBe("2 giờ");
  expect(formatCompactTimeAgoAsProse("2 giờ")).toBe("2 giờ trước");
});
