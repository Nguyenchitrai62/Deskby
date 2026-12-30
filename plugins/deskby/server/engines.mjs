import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { guardScript } from "./guard.mjs";
import { writeMcpConfig } from "./mcp.mjs";
import { readSteps } from "./steps.mjs";
import { SCHEMA, buildFixPrompt, buildPrompt, fixSchema, toResult } from "./prompt.mjs";

/** Chạy một chương trình, đưa prompt vào stdin, trả về chữ in ra. */
function run(command, args, { cwd, input, signal, env = process.env, onLine }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let rest = "";
    child.stdout.setEncoding("utf8").on("data", (d) => {
      out += d;
      if (!onLine) return;
      const lines = (rest + d).split("\n");
      rest = lines.pop();
      for (const line of lines) onLine(line);
    });
    child.stderr.setEncoding("utf8").on("data", (d) => { err = (err + d).slice(-4000); });
    const stop = () => {
      // Trên Windows phải dừng cả cây tiến trình con.
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
      else child.kill("SIGKILL");
    };
    signal?.addEventListener("abort", stop, { once: true });
    child.on("error", reject);
    child.on("close", (code) => {
      signal?.removeEventListener("abort", stop);
      resolve({ code, out, err });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

export const parseLines = (text) => text.split("\n").flatMap((line) => {
  try { return line.trim() ? [JSON.parse(line)] : []; } catch { return []; }
});

function findKey(value, key) {
  if (!value || typeof value !== "object") return undefined;
  if (Object.hasOwn(value, key)) return value[key];
  for (const child of Object.values(value)) {
    const found = findKey(child, key);
    if (found !== undefined) return found;
  }
  return undefined;
}

const QUOTA = /hit your .{0,40}limit|usage limit|rate.?limit|quota|too many requests/i;
const AUTH = /failed to authenticate|not logged in|please run \/login|authentication|unauthorized|token.{0,20}expired/i;

/** Đọc luồng JSON của `claude -p --output-format stream-json`. */
export function readClaude(text) {
  const events = parseLines(text);
  const failed = events.find((e) => e.type === "assistant" && e.error);
  const final = events.findLast((e) => e.type === "result");
  if (failed || !final || final.is_error) {
    const message = failed?.message?.content?.[0]?.text ?? final?.result ?? "";
    if (failed?.error === "rate_limit" || QUOTA.test(message)) {
      const until = Number(findKey(events.filter((e) => findKey(e, "status") === "rejected"), "resetsAt")) * 1000;
      return { kind: "error", error: "quota", reason: "Hết quota Claude", ...(until && { until }) };
    }
    if (failed?.error === "authentication_failed" || AUTH.test(message)) return { kind: "error", error: "auth", reason: "Claude trên máy chưa đăng nhập" };
    return { kind: "error", reason: "Claude lỗi khi chạy", detail: message.slice(0, 500) };
  }
  let out = final.structured_output;
  if (!out) try { out = JSON.parse(final.result); } catch { /* toResult báo sai khuôn */ }
  return toResult(out);
}

/** Đọc luồng JSON của `codex exec --json`. */
export function readCodex(text) {
  const events = parseLines(text);
  const failed = events.find((e) => e.type === "turn.failed");
  if (failed) {
    const message = String(failed.error?.message ?? "");
    if (/model_not_found|not supported when using/i.test(message)) return { kind: "error", error: "auth", reason: "Codex trên máy cần cập nhật hoặc đổi model", detail: message.slice(0, 500) };
    if (QUOTA.test(message)) return { kind: "error", error: "quota", reason: "Hết quota ChatGPT" };
    if (AUTH.test(message)) return { kind: "error", error: "auth", reason: "Codex trên máy chưa đăng nhập" };
    return { kind: "error", reason: "Codex lỗi khi chạy", detail: message.slice(0, 500) };
  }
  const last = events.findLast((e) => e.type === "item.completed" && e.item?.type === "agent_message");
  try { return toResult(JSON.parse(last.item.text)); } catch { return { kind: "error", reason: "Codex không trả lời", detail: text.slice(-500) }; }
}

/** Đọc JSON của `agy -p --output-format json`. */
export function readAntigravity(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return { kind: "error", reason: "Antigravity không trả lời" };
  let data;
  try { data = JSON.parse(raw); } catch {
    if (QUOTA.test(raw)) return { kind: "error", error: "quota", reason: "Hết quota Antigravity" };
    if (AUTH.test(raw)) return { kind: "error", error: "auth", reason: "Antigravity trên máy chưa đăng nhập" };
    return { kind: "error", reason: "Antigravity lỗi khi chạy", detail: raw.slice(0, 500) };
  }
  const failed = data.is_error || (data.status && data.status !== "SUCCESS") || data.error;
  if (failed) {
    const message = String(data.error?.message ?? data.error ?? data.response ?? data.status ?? "");
    if (QUOTA.test(message)) return { kind: "error", error: "quota", reason: "Hết quota Antigravity" };
    if (AUTH.test(message)) return { kind: "error", error: "auth", reason: "Antigravity trên máy chưa đăng nhập" };
    return { kind: "error", reason: "Antigravity lỗi khi chạy", detail: message.slice(0, 500) };
  }
  let out = data.structured_output;
  if (!out && typeof data.response === "string") {
    const start = data.response.indexOf("{");
    const end = data.response.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try { out = JSON.parse(data.response.slice(start, end + 1)); } catch { /* toResult báo sai khuôn */ }
    }
  }
  if (!out && Array.isArray(data.denied_actions) && data.denied_actions.length) {
    return { kind: "error", reason: "Antigravity bị chặn quyền khi chạy", detail: data.denied_actions.map((a) => a.display_name ?? a.action).join(", ") };
  }
  return toResult(out);
}

/** Trạm chạy bên trong một phiên Claude khác thì bỏ các biến của phiên đó. */
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE(CODE|_CODE)/.test(k)));

const SECRETS = ["**/.env", "**/.env.*", "**/*.pem", "**/*.key", "**/.git/**"];
/** Agent được dùng máy: thêm công cụ chạy lệnh, và mọi lần gọi đều phải qua guard.mjs. */
function machineArgs({ hosts, hidden, roots, guardFile, mcps = [], domains = [], repo = "" }) {
  writeFileSync(guardFile, guardScript({ hosts, hidden, mcps, domains }), { mode: 0o600 });
  const mcpFile = mcps.length ? writeMcpConfig(mcps, `${guardFile}.mcp-${randomUUID().slice(0, 8)}.json`, repo) : null;
  const node = process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {};
  const quote = (path) => `"${path.replace(/\\/g, "/")}"`;
  return {
    mcpFile,
    env: { ...node, GIT_PAGER: "cat", PAGER: "cat", GIT_EXTERNAL_DIFF: "", GIT_OPTIONAL_LOCKS: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes" },
    hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: `${quote(process.execPath)} ${quote(guardFile)}`, timeout: 20 }] }] },
    extra: ["--permission-prompts", "none", ...(mcpFile ? ["--mcp-config", mcpFile] : []), ...(roots.length ? ["--add-dir", ...roots] : [])],
  };
}

async function runClaude({ rules, task, tools, schema, extra, cwd, model, signal, trace, machine }) {
  const more = machine ? machineArgs(machine) : null;
  try {
    const args = ["-p", "--restricted", "--strict-mcp-config", "--tools", tools, "--output-format", "stream-json", "--verbose",
      "--json-schema", JSON.stringify(schema), "--append-system-prompt", rules,
      "--settings", JSON.stringify({ permissions: { deny: SECRETS.flatMap((p) => [`Read(${p})`, `Edit(${p})`]) }, ...(more && { hooks: more.hooks }) }), ...extra, ...(more?.extra ?? [])];
    if (model) args.push("--model", model);
    const onLine = trace && ((line) => { for (const event of parseLines(line)) for (const step of readSteps(event)) trace(step); });
    const r = await run("claude", args, { cwd, input: task, signal, env: { ...cleanEnv(), ...more?.env }, onLine });
    return r.out.trim() ? readClaude(r.out) : { kind: "error", reason: "Claude không chạy được", detail: r.err };
  } finally {
    if (more?.mcpFile) rmSync(more.mcpFile, { force: true });
  }
}

async function runAntigravity({ rules, task, schema, mode, extra = [], cwd, model, signal }) {
  const schemaFile = join(tmpdir(), `deskby-agy-${randomUUID()}.json`);
  writeFileSync(schemaFile, JSON.stringify(schema));
  try {
    const toolNote = mode === "accept-edits"
      ? "\n- Không chạy lệnh shell hay terminal; chỉ dùng công cụ đọc, tìm và sửa file trong thư mục hiện tại."
      : "\n- Không chạy lệnh shell hay terminal; chỉ dùng công cụ đọc và tìm file trong thư mục hiện tại.";
    const prompt = `${rules}${toolNote}\n\n${task}`;
    const args = ["-p", prompt, "--output-format", "json", "--json-schema", schemaFile, "--mode", mode, "--sandbox", ...extra];
    if (model) args.push("--model", model);
    const r = await run("agy", args, { cwd, input: "", signal });
    const out = r.out.trim();
    if (out) return readAntigravity(out);
    if (QUOTA.test(r.err)) return { kind: "error", error: "quota", reason: "Hết quota Antigravity" };
    if (AUTH.test(r.err)) return { kind: "error", error: "auth", reason: "Antigravity trên máy chưa đăng nhập" };
    return { kind: "error", reason: "Antigravity không chạy được", detail: r.err };
  } finally {
    rmSync(schemaFile, { force: true });
  }
}

const ENGINES = {
  // Chế độ --restricted: không chạy lệnh, không ra mạng, chỉ đọc trong thư mục được chia sẻ.
  claude: {
    label: "Claude Code",
    machine: true,
    run(job, { cwd, folders, model, signal, whole = false, hasKnowledge = true, repos = [], machine, trace }) {
      const { rules, task } = buildPrompt(job, { whole, hasKnowledge, repos, machine });
      return runClaude({ rules, task, trace, machine, tools: machine ? "Read,Grep,Glob,Bash" : "Read,Grep,Glob", schema: repos.length ? fixSchema(repos) : SCHEMA, extra: folders.length ? ["--add-dir", ...folders] : [], cwd, model, signal });
    },
    // Sửa file trong đúng một thư mục; vẫn không có công cụ chạy lệnh hay ra mạng.
    fix(plan, { cwd, model, signal, trace }) {
      const { rules, task } = buildFixPrompt(plan);
      return runClaude({ rules, task, trace, tools: "Read,Grep,Glob,Edit,Write", schema: SCHEMA, extra: ["--permission-mode", "acceptEdits"], cwd, model, signal });
    },
  },
  // Antigravity CLI: chạy trong sandbox, chế độ plan để điều tra và accept-edits khi sửa trong worktree riêng.
  antigravity: {
    label: "Antigravity",
    run(job, { cwd, folders = [], model, signal, whole = false, hasKnowledge = true, repos = [] }) {
      const { rules, task } = buildPrompt(job, { whole, hasKnowledge, repos });
      const extra = folders.flatMap((dir) => ["--add-dir", dir]);
      return runAntigravity({ rules, task, schema: repos.length ? fixSchema(repos) : SCHEMA, mode: "plan", extra, cwd, model, signal });
    },
    fix(plan, { cwd, model, signal }) {
      const { rules, task } = buildFixPrompt(plan);
      return runAntigravity({ rules, task, schema: SCHEMA, mode: "accept-edits", cwd, model, signal });
    },
  },
  // Codex ở chế độ chỉ đọc vẫn đọc được mọi file trên máy, nên phải bật rõ trong cấu hình.
  codex: {
    label: "ChatGPT Codex",
    async run(job, { cwd, model, signal, allowFullDiskRead }) {
      if (!allowFullDiskRead) return { kind: "error", error: "auth", reason: "Codex chưa được chủ cho phép đọc máy" };
      const { rules, task } = buildPrompt(job);
      const schema = join(tmpdir(), "deskby-codex-schema.json");
      writeFileSync(schema, JSON.stringify(SCHEMA));
      const args = ["exec", "-", "--json", "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check", "--output-schema", schema, "-C", cwd];
      if (model) args.push("-m", model);
      // Bản cài bằng npm trên Windows là file .cmd, gọi thẳng file js để khỏi qua shell.
      const [command, head] = process.platform === "win32"
        ? [process.execPath, [join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "npm", "node_modules", "@openai", "codex", "bin", "codex.js")]]
        : ["codex", []];
      const r = await run(command, [...head, ...args], { cwd, input: `${rules}\n\n${task}`, signal });
      return r.out.trim() ? readCodex(r.out) : { kind: "error", reason: "Codex không chạy được", detail: r.err };
    },
  },
  // Agent khác chạy bằng dòng lệnh, ví dụ Antigravity CLI: nhận lời giao việc ở stdin, in ra một JSON đúng khuôn.
  command: {
    label: "Lệnh riêng",
    async run(job, { cwd, command, signal }) {
      if (!Array.isArray(command) || !command.length) return { kind: "error", error: "auth", reason: "Trạm chưa khai lệnh chạy agent" };
      const { rules, task } = buildPrompt(job);
      const r = await run(command[0], command.slice(1), { cwd, input: `${rules}\n\nTrả về đúng một JSON theo khuôn: ${JSON.stringify(SCHEMA)}\n\n${task}`, signal });
      const start = r.out.indexOf("{");
      try { return toResult(JSON.parse(r.out.slice(start, r.out.lastIndexOf("}") + 1))); } catch { /* xét lỗi bên dưới */ }
      if (QUOTA.test(r.out + r.err)) return { kind: "error", error: "quota", reason: "Hết quota" };
      return { kind: "error", reason: "Agent trả lời sai khuôn", detail: (r.err || r.out).slice(-500) };
    },
  },
  // Agent giả để thử Deskby mà không tốn quota.
  fake: {
    label: "Agent thử",
    async fix(plan, { cwd }) {
      writeFileSync(join(cwd, plan.plan.includes("cấm") ? "AGENTS.md" : "sua.txt"), `${plan.plan}\n`);
      return { kind: "answer", text: "Đã sửa sua.txt." };
    },
    machine: true,
    async run(job, { signal, repos = [], delayMs = 900, trace, machine }) {
      trace?.({ type: "tool", id: "1", tool: "Read", detail: "README.md" });
      trace?.({ type: "result", id: "1", output: machine ? `máy: ${machine.hosts.join(",")}` : "chỉ folder", failed: false });
      await new Promise((resolve) => { const t = setTimeout(resolve, delayMs); signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true }); });
      const t = job.text.toLowerCase();
      if (t.includes("hết quota")) return { kind: "error", error: "quota", reason: "Hết quota Claude", until: Date.now() + 60000 };
      if (job.instruction) return { kind: "answer", text: `${job.owner} dặn: ${job.instruction}. Mình làm theo rồi nhé.` };
      if (/merge|deploy|quyền/.test(t)) return { kind: "owner", situation: `${job.requester} nhờ một việc chỉ bạn được quyết.`, suggestion: "Ok, chiều nay mình xem rồi báo lại nhé." };
      if (repos.length && t.includes("sửa mã")) return { kind: "fix", repo: repos[0], situation: "Sai ở a.txt", suggestion: job.text, text: "" };
      if (/lỗi|sai/.test(t) && !/\.pdf/.test(JSON.stringify(job.history.at(-1)))) return { kind: "ask", text: "Cho mình xin tên file pdf bị lỗi với?" };
      const other = /nhờ\s+(?:agent\s+)?(\w+)/.exec(t)?.[1];
      const call = job.others.find((o) => o.id === other);
      if (call) return { kind: "answer", text: `Phần này của ${call.name}, để mình hỏi.`, call: { id: call.id, text: "xem giúp phần này" } };
      return { kind: "answer", text: `(agent thử) Mình đã nhận: "${job.text.slice(0, 120)}".` };
    },
  },
};

export function getEngine(name) {
  const engine = Object.hasOwn(ENGINES, name) && ENGINES[name];
  if (!engine) throw new Error(`Không có loại agent "${name}". Chọn: ${Object.keys(ENGINES).join(", ")}`);
  return engine;
}
