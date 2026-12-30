// Khoá nhận diện thiết bị Ed25519 lưu riêng trên máy này, không bị xoá khi đổi hoặc rời máy chủ.
import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type DeviceKey = {
  publicKey: string;
  sign(message: string): string;
};

type StoredKey = { publicKey: string; privateKey: string };

/** Đọc hoặc tạo mới cặp khoá Ed25519 cho máy này (dạng DER base64url). */
export function loadDeviceKey(dir: string): DeviceKey {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "thiet-bi.json");
  let stored: StoredKey | null = null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<StoredKey>;
    if (typeof parsed.publicKey === "string" && typeof parsed.privateKey === "string" && parsed.publicKey && parsed.privateKey) {
      stored = { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
    }
  } catch { /* tạo mới bên dưới */ }

  if (!stored) {
    const pair = generateKeyPairSync("ed25519");
    stored = {
      publicKey: pair.publicKey.export({ type: "spki", format: "der" }).toString("base64url"),
      privateKey: pair.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
    };
    writeFileSync(`${file}.tmp`, JSON.stringify(stored, null, 1), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }

  const privateKey = createPrivateKey({ key: Buffer.from(stored.privateKey, "base64url"), format: "der", type: "pkcs8" });
  return {
    publicKey: stored.publicKey,
    sign: (message: string) => sign(null, Buffer.from(message, "utf8"), privateKey).toString("base64url"),
  };
}
