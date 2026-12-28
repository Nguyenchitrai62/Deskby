import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, openSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { HOME, LAB, CLI, PORTS, REPO } from "./common.mjs";

mkdirSync(HOME, { recursive: true });
writeFileSync(join(HOME, "config.json"), JSON.stringify({ version: 1, daemon: { listen: `127.0.0.1:${PORTS.daemon}`, relay: { enabled: false }, cors: { allowedOrigins: [`http://127.0.0.1:${PORTS.web}`] } },
  agents: { providers: { gia: { extends: "acp", label: "Agent giả", command: [process.execPath, fileURLToPath(new URL("agent-gia.mjs", import.meta.url))] } } } }));
const paseo = (...args) => execFileSync(process.execPath, [CLI, "--home", HOME, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const pids = ["web", "deskby"].map((name) => {
  const log = openSync(join(LAB, `${name}.log`), "w");
  const child = spawn(process.execPath, ["--no-warnings", fileURLToPath(new URL(`${name}.mjs`, import.meta.url))], { detached: true, windowsHide: true, stdio: ["ignore", log, log] });
  child.unref();
  return child.pid;
});
writeFileSync(join(LAB, "pids.json"), JSON.stringify(pids));
paseo("start");
// Phòng, lịch và "Có gì mới" có sẵn trong phần nền, không phải cài.
