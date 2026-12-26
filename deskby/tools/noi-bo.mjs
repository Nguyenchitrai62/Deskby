// Địa chỉ máy chủ của riêng bạn, đọc từ deskby/noi-bo.json (không đưa lên git; mẫu ở noi-bo.example.json).
import { readFileSync } from "node:fs";

const read = () => { try { return JSON.parse(readFileSync(new URL("../noi-bo.json", import.meta.url), "utf8")); } catch { return {}; } };
const own = read();
/** Tên máy để ssh vào, địa chỉ mọi người mở, và địa chỉ các máy đứng giữa (tunnel, container). */
export const HOST = process.env.OFFICE_SSH || own.ssh;
export const SERVER = own.url;
export const PROXY = own.proxy;
/** Cổng mở thêm trên máy chủ, ngoài 8790. */
export const PORT = own.port;
export const needHost = () => { if (!HOST) { console.error("Chưa khai máy chủ: chép noi-bo.example.json thành noi-bo.json rồi điền"); process.exit(1); } };
