import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { allowed } from "../truc/chan.mjs";

const here = fileURLToPath(new URL("../truc/", import.meta.url));

test("chốt chặn phiên trực: chỉ mở đúng những việc cần", () => {
  const run = { run_in_background: true };
  for (const [tool, input] of [
    ["Read", { file_path: `${here}viec.md` }], ["Read", { file_path: `${here}tri-thuc/a/b.md` }], ["Grep", { pattern: "x", path: `${here}tri-thuc` }],
    ["Write", { file_path: `${here}tra-loi.json` }], ["Bash", { command: "node cho-viec.mjs", ...run }], ["mcp__ccd_turn__wrap_up", {}],
  ]) assert.equal(allowed(tool, input), true, `${tool} ${JSON.stringify(input)}`);
  for (const [tool, input] of [
    ["Read", { file_path: `${here}../station.json` }], ["Read", { file_path: `${here}tri-thuc/../../.env` }], ["Read", { file_path: `${here}viec.json` }], ["Read", {}],
    ["Grep", { pattern: "x" }], ["Glob", { pattern: "../**", path: `${here}tri-thuc` }], ["Write", { file_path: `${here}chan.mjs` }], ["Write", { file_path: `${here}.claude/settings.json` }],
    ["Edit", { file_path: `${here}tra-loi.json` }], ["Bash", { command: "node cho-viec.mjs; git push", ...run }], ["Bash", { command: "node cho-viec.mjs" }], ["Bash", { command: "node cho-viec.mjs\nwhoami", ...run }],
    ["mcp__slack__slack_send_message", {}], ["WebFetch", {}], ["Agent", {}],
  ]) assert.equal(allowed(tool, input), false, `${tool} ${JSON.stringify(input)}`);
});
