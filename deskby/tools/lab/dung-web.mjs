// Dựng bản web của app Office vào chỗ thử, không đụng bản đang phát: node tools/lab/dung-web.mjs
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { LAB, REPO } from "./common.mjs";

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PASEO|PATH$)/i.test(k)));
Object.assign(env, { APP_VARIANT: "office", NODE_ENV: "production", CI: "1", EXPO_NO_TELEMETRY: "1", Path: `C:\\Windows\\System32;${process.env.Path ?? process.env.PATH}` });
const { status } = spawnSync(`npx expo export --platform web --output-dir "${join(LAB, "app-rieng")}"`, { cwd: join(REPO, "packages", "app"), env, stdio: "inherit", shell: true });
process.exit(status ?? 1);
