// Nạp danh sách MCP đã khai trên máy (Claude Code) để chủ chọn cho agent phòng dùng ở chế độ chỉ đọc.
// Không trả khoá hay biến môi trường ra giao diện; chỉ tạo file tạm chứa đúng các MCP chủ đã bật.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const CLOUD_SLACK = "claude_ai_Slack";

function readJsonSafe(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; }
}

/** Đọc các MCP bị khoá cứng trong `.claude/settings.json` của repo tri thức (ví dụ `mcp__erp-sit`). */
function deniedMcps(repo) {
  const denied = new Set();
  if (!repo) return denied;
  const settings = readJsonSafe(join(repo, ".claude", "settings.json"));
  const list = settings?.permissions?.deny;
  if (!Array.isArray(list)) return denied;
  for (const item of list) {
    const match = /^mcp__([^_*]+)(?:__\*?)?$/.exec(String(item ?? "").trim());
    if (match) denied.add(match[1]);
  }
  return denied;
}

/** Gom các MCP khai trong `~/.claude.json` và `<repo>/.mcp.json`. */
function collectConfigs(repo, home = homedir()) {
  const found = new Map();
  const globalCfg = readJsonSafe(join(home, ".claude.json"));
  if (globalCfg?.mcpServers && typeof globalCfg.mcpServers === "object") {
    for (const [name, cfg] of Object.entries(globalCfg.mcpServers)) {
      if (cfg && typeof cfg === "object") found.set(name, cfg);
    }
  }
  if (repo) {
    const proj = readJsonSafe(join(repo, ".mcp.json"));
    const servers = proj?.mcpServers ?? proj;
    if (servers && typeof servers === "object") {
      for (const [name, cfg] of Object.entries(servers)) {
        if (cfg && typeof cfg === "object" && (cfg.command || cfg.url || cfg.type)) found.set(name, cfg);
      }
    }
  }
  const hasCloudSlack = !!globalCfg?.claudeAiMcpEverConnected
    || (!!repo && JSON.stringify(readJsonSafe(join(repo, ".claude", "settings.json")) ?? "").includes("claude_ai_Slack"));
  return { found, hasCloudSlack };
}

/** Tên các MCP sẵn có trên máy (đã bỏ mục bị khoá cứng trong repo tri thức). Không lộ cấu hình hay khoá. */
export function listMcpServers(repo = "", home = homedir()) {
  const denied = deniedMcps(repo);
  const { found, hasCloudSlack } = collectConfigs(repo, home);
  const names = [...found.keys()].filter((name) => !denied.has(name));
  if (hasCloudSlack && !denied.has(CLOUD_SLACK) && !names.includes(CLOUD_SLACK)) names.push(CLOUD_SLACK);
  return names.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })).slice(0, 40);
}

/**
 * Tạo file `--mcp-config` tạm chứa đúng các MCP chủ đã chọn (trừ MCP đám mây có sẵn trong Claude).
 * Trả về đường dẫn file nếu có ít nhất một MCP cấu hình cục bộ, hoặc null.
 */
export function writeMcpConfig(selected, outFile, repo = "", home = homedir()) {
  const list = Array.isArray(selected) ? selected : [];
  if (!list.length) return null;
  const denied = deniedMcps(repo);
  const { found } = collectConfigs(repo, home);
  const mcpServers = {};
  for (const name of list) {
    if (denied.has(name) || !found.has(name)) continue;
    mcpServers[name] = found.get(name);
  }
  if (!Object.keys(mcpServers).length) return null;
  writeFileSync(outFile, JSON.stringify({ mcpServers }), { mode: 0o600 });
  return outFile;
}
