import { readFileSync, renameSync, writeFileSync } from "node:fs";

/** Ghi qua file tạm để mất điện giữa chừng không làm hỏng file. */
export function readJson<T>(path: string, fallback: T): T {
  try { return { ...fallback, ...JSON.parse(readFileSync(path, "utf8")) }; } catch { return structuredClone(fallback); }
}
export function writeJson(path: string, value: unknown): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 1), { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}
