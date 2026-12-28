import type { Rule } from "./work";
import { tr } from "./text.ts";

const two = (n: number) => String(n).padStart(2, "0");
const days = () => [tr`Chủ nhật`, tr`thứ 2`, tr`thứ 3`, tr`thứ 4`, tr`thứ 5`, tr`thứ 6`, tr`thứ 7`];
export const WORKDAYS = [1, 2, 3, 4, 5];

export function describeRule(rule: Rule): string {
  if (rule.type === "every") return rule.minutes % 1440 === 0 ? tr`Mỗi ${rule.minutes / 1440} ngày` : rule.minutes % 60 === 0 ? tr`Mỗi ${rule.minutes / 60} giờ` : tr`Mỗi ${rule.minutes} phút`;
  const at = `${rule.hour}:${two(rule.minute)}`;
  const picked = [...rule.days].sort((a, b) => (a || 7) - (b || 7));
  if (!picked.length || picked.length === 7) return tr`Mỗi ngày lúc ${at}`;
  if (picked.join() === WORKDAYS.join()) return tr`Thứ 2 đến thứ 6 lúc ${at}`;
  return tr`${picked.map((d) => days()[d]).join(", ").replace(/^./, (c) => c.toUpperCase())} lúc ${at}`;
}

/** Lần chạy kế tiếp sau `from`, theo giờ của máy chạy agent. */
export function nextRun(rule: Rule, from: number, last: number | null): number {
  if (rule.type === "every") return Math.max((last ?? from) + rule.minutes * 60000, from + 1000);
  for (let add = 0; add <= 7; add++) {
    const d = new Date(from);
    d.setDate(d.getDate() + add);
    d.setHours(rule.hour, rule.minute, 0, 0);
    if (d.getTime() > from && (!rule.days.length || rule.days.includes(d.getDay()))) return d.getTime();
  }
  return from + 864e5;
}

const clean = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
const PARTS: Record<string, number> = { sang: 8, trua: 12, chieu: 14, toi: 20, dem: 22 };

const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const EN_PARTS: Record<string, number> = { morning: 8, noon: 12, afternoon: 14, evening: 20, night: 22 };

/** Câu tiếng Anh: "every morning at 8:30", "friday at 17:00", "every 2 hours", "weekdays at 9am". */
function parseEnglish(s: string): Rule | null {
  const every = /\bevery\s+(?:(\d+)\s*)?(minutes?|mins?|hours?|days)\b/.exec(s);
  if (every && (every[1] || /^hour/.test(every[2]))) {
    const n = Number(every[1] || 1), minutes = /^m/.test(every[2]) ? n : /^h/.test(every[2]) ? n * 60 : n * 1440;
    if (minutes >= 5 && minutes <= 10080) return { type: "every", minutes };
  }
  const days = new Set<number>();
  if (/\b(weekdays?|workdays?|monday (?:to|through|-) friday)\b/.test(s)) for (const d of WORKDAYS) days.add(d);
  else {
    WEEK.forEach((name, d) => { if (new RegExp(`\\b${name}s?\\b`).test(s)) days.add(d); });
    if (/\bweekends?\b/.test(s)) { days.add(6); days.add(0); }
  }
  const part = /\b(?:every|each|day|in the|at|on)\s+(morning|noon|afternoon|evening|night)\b/.exec(s)?.[1] ?? /\b(?:sun|mon|tues|wednes|thurs|fri|satur|week)days?\s+(morning|noon|afternoon|evening|night)s?\b/.exec(s)?.[1];
  const time = /\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/.exec(s) ?? /\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/.exec(s) ?? /\b(\d{1,2})()\s*(am|pm)\b/.exec(s);
  const repeats = days.size > 0 || /\b(?:every|each)\s+(?:day|morning|noon|afternoon|evening|night|week)\b|\bdaily\b/.test(s);
  if (!repeats || (!time && !part && !/\bdaily\b/.test(s))) return null;
  let hour = time ? Number(time[1]) : EN_PARTS[part ?? "morning"];
  if (time && hour < 12 && (time[3] === "pm" || (!time[3] && part && ["afternoon", "evening", "night"].includes(part)))) hour += 12;
  if (time?.[3] === "am" && hour === 12) hour = 0;
  return hour > 23 ? null : { type: "at", hour, minute: Number(time?.[2] || 0), days: [...days] };
}

/** Đọc giờ giấc trong câu: "mỗi sáng 9h", "thứ 2 lúc 8h30", "cứ 2 tiếng", hoặc câu tiếng Anh. Không có thì null. */
export function parseRule(text: string): Rule | null {
  return parseVietnamese(text) ?? parseEnglish(text.toLowerCase());
}

function parseVietnamese(text: string): Rule | null {
  // "đêm qua", "sáng nay" nói về dữ liệu cần xem, không phải giờ chạy.
  const s = clean(text).replace(/\b(sang|trua|chieu|toi|dem|hom) (qua|nay|truoc)\b/g, " ");
  const every = /\b(?:moi|cu|cach)\s+(\d+)\s*(phut|p|gio|h|tieng|ngay)\b(?!\s*(?:sang|chieu|toi|\d))/.exec(s) ?? /\bmoi\s+()(gio|tieng)\b/.exec(s);
  if (every) {
    const n = Number(every[1] || 1);
    const minutes = /^p/.test(every[2]) ? n : every[2] === "ngay" ? n * 1440 : n * 60;
    if (minutes >= 5 && minutes <= 10080) return { type: "every", minutes };
  }
  const days = new Set<number>();
  if (/\b(ngay lam viec|ngay thuong|ngay trong tuan|thu 2 (den|toi) thu 6)\b/.test(s)) for (const d of WORKDAYS) days.add(d);
  else {
    for (const [, n] of s.matchAll(/\b(?:thu|t)\s*([2-7])\b/g)) days.add(Number(n) - 1);
    if (/\b(chu nhat|cn)\b/.test(s)) days.add(0);
    if (/\bcuoi tuan\b/.test(s)) { days.add(6); days.add(0); }
  }
  // "tới" bỏ dấu cũng thành "toi", nên chỉ nhận buổi đứng ngay sau giờ, sau "mỗi/hằng", hoặc sau tên ngày.
  const part = /(?:\d\s*(?:h|gio|ruoi)?|\bmoi|\bhang|\bbuoi|\bthu \d|\bchu nhat)\s+(sang|trua|chieu|toi|dem)\b/.exec(s)?.[1];
  const time = /\b(\d{1,2})\s*(?:h|gio|:)\s*(\d{2})?\s*(ruoi)?/.exec(s);
  const repeats = /\b(moi|hang)\s+(ngay|sang|trua|chieu|toi|dem|tuan)\b/.test(s) || days.size > 0;
  if (!time && !(repeats && part)) return null;
  if (!repeats && !part) return null;
  let hour = time ? Number(time[1]) : PARTS[part!];
  if (time && hour < 12 && part && ["chieu", "toi", "dem"].includes(part)) hour += 12;
  if (hour > 23) return null;
  return { type: "at", hour, minute: time?.[3] ? 30 : Number(time?.[2] ?? 0), days: [...days] };
}

const LEAD = /^(?:(?:moi|hang|cu|cach|cac|vao|luc|va|den|buoi|ngay|lam viec|thuong|trong tuan|cuoi tuan|tuan|chu nhat|cn|thu [2-7]|t[2-7]|sang|trua|chieu|toi|dem|ruoi|\d{1,2}\s*(?:h|gio|:)\s*(?:\d{2})?|\d+\s*(?:phut|tieng|gio|ngay)|phut|tieng|gio)(?:[\s,:]+))+/;

const ENGLISH_LEAD = /^(?:(?:every|each|daily|on|at|in|the|and|to|through|day|week|morning|noon|afternoon|evening|night|weekdays?|weekends?|(?:sun|mon|tues|wednes|thurs|fri|satur)days?|\d+ (?:minutes?|hours?|days)|hour|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?:[\s,:]+))+/i;

/** Tên ngắn cho lịch: bỏ phần giờ giấc ở đầu câu, vì giờ đã hiện riêng. */
export function titleOf(prompt: string): string {
  const line = prompt.trim().split("\n")[0].normalize("NFC");
  const english = parseVietnamese(line) ? null : ENGLISH_LEAD.exec(line);
  if (english && parseRule(line)) return named(line, line.slice(english[0].length).trim());
  const lead = parseRule(line) ? (LEAD.exec(clean(line))?.[0].length ?? 0) : 0;
  const rest = line.slice(lead).trim();
  return named(line, rest);
}

function named(line: string, rest: string): string {
  const name = rest.length < 4 ? line : rest;
  return (name[0].toUpperCase() + name.slice(1)).slice(0, 80);
}
