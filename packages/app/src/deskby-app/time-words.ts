import { i18n } from "@/i18n/i18next";

const UNITS = { m: "phút", h: "giờ", d: "ngày" } as const;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** Paseo viết thời gian bằng tiếng Anh ở mọi ngôn ngữ: "just now", "5m ago", "2h", "Jan 15". */
export function timeWords(english: string): string {
  if (!i18n.language?.startsWith("vi")) return english;
  if (english === "just now" || english === "now") return "vừa xong";
  const elapsed = /^(\d+)([mhd])( ago)?$/.exec(english);
  if (elapsed) {
    const [, count, unit, ago] = elapsed;
    return `${count} ${UNITS[unit as keyof typeof UNITS]}${ago ? " trước" : ""}`;
  }
  const date = /^([A-Z][a-z]{2}) (\d+)$/.exec(english);
  return date ? `${date[2]}/${MONTHS.indexOf(date[1]) + 1}` : english;
}
