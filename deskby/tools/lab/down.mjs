import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOME, LAB, CLI } from "./common.mjs";

for (const pid of JSON.parse(readFileSync(join(LAB, "pids.json"), "utf8"))) try { process.kill(pid); } catch { /* đã tắt */ }
execFileSync(process.execPath, [CLI, "--home", HOME, "daemon", "stop"], { stdio: "inherit" });
