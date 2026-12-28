import { fileURLToPath } from "node:url";
import { join } from "node:path";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** Gốc repo: app Deskby nằm ở packages/app. */
export const REPO = join(ROOT, "..");
export const LAB = join(ROOT, "data", "lab");
export const PASEO = join(process.env.LOCALAPPDATA ?? "", "Programs", "Paseo", "resources");
/** Phần nền dựng từ chính repo này: npm run build:server. */
export const CLI = join(REPO, "packages", "cli", "bin", "paseo");
export const HOME = join(LAB, "home");
export const PORTS = { daemon: 6791, web: 8099, deskby: 8795 };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
