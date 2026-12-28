import { DEFAULT_RELAY_ENDPOINT } from "@getpaseo/protocol/daemon-endpoints";

/**
 * Bản dịch của Paseo giữ nguyên trong mã để dễ lấy bản mới; lúc nạp thì đổi tên app thành Deskby.
 * File này được nạp cùng bản dịch, nên không gọi `isDeskbyApp` để khỏi kéo cả app theo.
 */
export function withDeskbyName<T>(resources: T): T {
  return globalThis.__DESKBY_APP__ === undefined ? resources : (rename(resources) as T);
}

/** Máy chủ trung gian mượn của Paseo; người dùng chỉ cần biết là đi qua Internet. */
export function shownEndpoint(endpoint: string): string {
  return globalThis.__DESKBY_APP__ !== undefined && endpoint === DEFAULT_RELAY_ENDPOINT
    ? "Internet"
    : endpoint;
}

function rename(value: unknown): unknown {
  if (typeof value === "string") return value.replaceAll("Paseo", "Deskby");
  if (Array.isArray(value)) return value.map(rename);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rename(item)]));
}
