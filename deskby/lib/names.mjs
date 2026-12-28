// Tên người, mã phân biệt và mã thêm thiết bị. Không đụng tới kho dữ liệu.
import { randomInt } from "node:crypto";

const MAX_NAME = 60;
/** Không có 0, O, 1, I, L để đọc cho nhau nghe hay gõ lại không nhầm. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const pick = (from, length) => Array.from({ length }, () => from[randomInt(from.length)]).join("");

/** Bỏ thứ mắt không thấy: ký tự ẩn, dấu cách thừa, hai kiểu lưu của cùng một chữ có dấu. Sau đó giống hệt mới là trùng. */
export const cleanName = (name) => String(name ?? "").normalize("NFC").replace(/\p{Cf}/gu, "").replace(/[\p{C}\p{Z}]+/gu, " ").trim().slice(0, MAX_NAME).trim();

/** Mã tài khoản, hiện ra khi hai người trùng tên. Không phải khoá. */
export const newTag = () => pick("0123456789abcdef", 4);

/** Mã thêm thiết bị, dạng K7QD-3MXP. */
export const newDeviceCode = () => `${pick(LETTERS, 4)}-${pick(LETTERS, 4)}`;
export const cleanDeviceCode = (text) => {
  const code = String(text ?? "").replace(/^.*#may-/s, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : "";
};

export const fullName = (m) => `${m.name} #${m.tag}`;

/** Tên hiện trong một nhóm người: ai trùng y hệt thì kèm mã. */
export function labels(people) {
  const count = new Map();
  for (const p of people) count.set(p.name, (count.get(p.name) ?? 0) + 1);
  return new Map(people.map((p) => [p.id, count.get(p.name) > 1 ? fullName(p) : p.name]));
}
