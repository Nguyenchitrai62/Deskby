/** Lỗi vì hết hạn mức hoặc máy chủ quá tải, tức là chỉ cần chờ rồi làm tiếp. */
export function isLimitError(code: string | undefined, message: string): boolean {
  if (/^(rate_limit|usageLimitExceeded|usage_limit_reached)$/.test(code ?? "")) return true;
  return /hit your .{0,40}limit|usage limit|rate.?limit(ed)?\b|quota exceeded|too many requests/i.test(message);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Lệch giờ của một múi giờ so với UTC tại thời điểm `at`, tính bằng mili giây. */
function zoneOffset(zone: string | undefined, at: number): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(at);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(at / 1000) * 1000;
  } catch {
    return zone ? zoneOffset(undefined, at) : 0;
  }
}

/** Đọc giờ mở lại trong câu báo lỗi của Claude và Codex. Không đọc được thì trả null. */
export function parseReset(message: string, now: number): number | null {
  const wait = /(?:try again|resets?) in\s+((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b[\s,and]*)+)/i.exec(message);
  if (wait) {
    let ms = 0;
    for (const [, n, unit] of wait[1].matchAll(/(\d+)\s*(d|h|m|s)/gi)) ms += Number(n) * { d: 864e5, h: 36e5, m: 6e4, s: 1e3 }[unit.toLowerCase() as "d" | "h" | "m" | "s"];
    return ms ? now + ms : null;
  }
  const m = /(?:resets?|try again at)\s+(?:on\s+)?(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?:,|\s+at)?\s+)?(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*\(([\w/+-]+)\))?/i.exec(message);
  if (!m) return null;
  const [, monthName, day, year, hourText, minute = "0", half, zone] = m;
  let hour = Number(hourText);
  if (half) hour = (hour % 12) + (half.toLowerCase() === "pm" ? 12 : 0);
  if (hour > 23 || Number(minute) > 59) return null;
  const offset = zoneOffset(zone, now);
  const local = new Date(now + offset); // đọc bằng các hàm UTC là ra giờ của múi giờ đó
  const month = monthName ? MONTHS.indexOf(monthName.toLowerCase()) : local.getUTCMonth();
  if (month < 0) return null;
  const at = (y: number, d: number) => Date.UTC(y, month, d, hour, Number(minute)) - offset;
  if (monthName) {
    const exact = at(year ? Number(year) : local.getUTCFullYear(), Number(day));
    return !year && exact < now - 864e5 ? at(local.getUTCFullYear() + 1, Number(day)) : exact;
  }
  const today = at(local.getUTCFullYear(), local.getUTCDate());
  return today > now ? today : today + 864e5;
}
