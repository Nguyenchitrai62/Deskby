import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCoordinator } from "../lib/coordinator.mjs";
import { maskSecrets } from "../../plugins/deskby/server/mask.mjs";
import { checkKey, createAssistant } from "../lib/assistant.mjs";
import { createSlack } from "../lib/slack.mjs";
import { getEngine, readAntigravity, readClaude, readCodex } from "../../plugins/deskby/server/engines.mjs";
import { buildPrompt, toResult } from "../../plugins/deskby/server/prompt.mjs";
import { runStation, shareKnowledge } from "../../plugins/deskby/server/station.mjs";
import { start } from "../server.mjs";

const lines = (...events) => events.map((e) => JSON.stringify(e)).join("\n");
const until = async (check, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const value = await check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("đợi quá lâu");
};

// Hai mẫu lỗi đầu theo đúng dạng Claude trả ngày 24/12/2026 trên máy An.
test("đọc kết quả Claude: hết quota, hết đăng nhập, trả lời đúng khuôn, sai khuôn", () => {
  const quota = readClaude(lines(
    { type: "assistant", error: "rate_limit", apiErrorStatus: 429, quotaLimits: { status: "rejected", resetsAt: 1798100400, rateLimitType: "five_hour" }, message: { content: [{ type: "text", text: "You've hit your 5-hour limit · resets 3:20pm" }] } },
    { type: "result", is_error: true, result: "You've hit your 5-hour limit" }));
  assert.deepEqual([quota.error, quota.until], ["quota", 1798100400000]);
  assert.equal(readClaude(lines({ type: "assistant", error: "authentication_failed", message: { content: [{ text: "Failed to authenticate" }] } }, { type: "result", is_error: true })).error, "auth");
  const good = { kind: "answer", text: "ok", situation: "", suggestion: "", call_agent: "", call_text: "" };
  assert.equal(readClaude(lines({ type: "result", structured_output: good })).text, "ok");
  assert.equal(readClaude(lines({ type: "result", result: "chữ tự do" })).kind, "error");
  assert.equal(readClaude("").kind, "error");
});

test("đọc kết quả Antigravity: đúng khuôn, bọc chữ, hết quota, hết đăng nhập, rỗng", () => {
  const good = { kind: "answer", text: "bản 1.2.3", situation: "", suggestion: "", call_agent: "", call_text: "" };
  assert.equal(readAntigravity(JSON.stringify({ status: "SUCCESS", structured_output: good })).text, "bản 1.2.3");
  assert.equal(readAntigravity(JSON.stringify({ status: "SUCCESS", response: "```json\n" + JSON.stringify({ kind: "ask", text: "file nào?" }) + "\n```" })).kind, "ask");
  assert.equal(readAntigravity(JSON.stringify({ status: "ERROR", error: "Rate limit exceeded" })).error, "quota");
  assert.equal(readAntigravity(JSON.stringify({ is_error: true, error: { message: "Not logged in, please run /login" } })).error, "auth");
  assert.equal(readAntigravity("Failed to authenticate").error, "auth");
  assert.match(readAntigravity(JSON.stringify({ status: "SUCCESS", response: "", denied_actions: [{ action: "command", display_name: "Bash" }] })).reason, /chặn quyền/);
  assert.equal(readAntigravity("").kind, "error");
  const agy = getEngine("antigravity");
  assert.equal(agy.label, "Antigravity");
  assert.equal(typeof agy.run, "function");
  assert.equal(typeof agy.fix, "function");
});

test("đọc kết quả Codex", () => {
  const model = JSON.stringify({ status: 400, error: { code: "model_not_found", message: "The 'gpt-6.2-sol' model is not supported when using Codex with a ChatGPT account." } });
  assert.match(readCodex(lines({ type: "turn.failed", error: { message: model } })).reason, /cập nhật hoặc đổi model/);
  assert.equal(readCodex(lines({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify({ kind: "ask", text: "file nào?" }) } }, { type: "turn.completed" })).kind, "ask");
});

test("nhờ agent khác: bỏ tiền tố @agent-", () => {
  assert.equal(toResult({ kind: "answer", text: "a", call_agent: "@agent-binh", call_text: "b" }).call.id, "binh");
});

test("Codex không chạy khi chủ chưa cho phép đọc cả máy", async () => {
  assert.match((await getEngine("codex").run({}, {})).reason, /chưa được chủ cho phép/);
});

test("chỉ chép đúng phần chia sẻ, bỏ .env, không cho ra ngoài repo", () => {
  const dir = mkdtempSync(join(tmpdir(), "chia-"));
  mkdirSync(join(dir, "repo/kien-thuc"), { recursive: true });
  for (const [f, c] of [["repo/kien-thuc/a.md", "a"], ["repo/kien-thuc/.env", "k"], ["repo/rieng.md", "x"], ["ngoai.md", "n"]]) writeFileSync(join(dir, f), c);
  const out = join(dir, "out");
  shareKnowledge(join(dir, "repo"), ["kien-thuc"], out);
  assert.equal(readFileSync(join(out, "kien-thuc/a.md"), "utf8"), "a");
  assert.ok(!existsSync(join(out, "kien-thuc/.env")) && !existsSync(join(out, "rieng.md")));
  for (const bad of ["../ngoai.md", ".env", ".git"]) assert.throws(() => shareKnowledge(join(dir, "repo"), [bad], out));
  rmSync(dir, { recursive: true, force: true });
});

test("điều phối Gemini: gửi đúng khuôn, che khoá, dùng ngưỡng, đổi model dự phòng", async () => {
  const calls = [];
  let answers = { work: { noul: 0.95 }, owner: { noul: 0.1 }, who: { choice: "binh", confidence: 0.9 } };
  const c = createCoordinator({ apiKey: "k", fetchImpl: async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (calls.length === 1) return { ok: false, status: 503 };
    return { ok: true, json: async () => ({ answers }) };
  } });
  const agents = [{ id: "an", name: "An", skills: "web" }, { id: "binh", name: "Bình", skills: "server" }];
  const ask = () => c.route({ text: "mật khẩu: abc123 server lỗi", sender: "Cường", agents });
  assert.deepEqual(await ask(), { work: true, target: "binh", needsOwner: false, harmful: false });
  answers = { ...answers, harm: { noul: 0.9 } };
  assert.equal((await ask()).harmful, true);
  assert.deepEqual(calls.slice(0, 2).map((x) => x.body.model), ["gemini-decision-2", "gemini-decision-1"]);
  assert.ok(!calls[0].body.input.includes("abc123"));
  answers = { ...answers, who: { choice: "binh", confidence: 0.4 } };
  assert.equal((await ask()).target, null);
  assert.equal(createCoordinator({}), null);
  assert.ok(!maskSecrets(`token glpat-${"a".repeat(20)}`).includes("aaaa"));
});

test("Slack: không token thì ghi lại, có token thì báo đúng kết quả", async () => {
  assert.equal(await createSlack().send("U1", "x"), "simulated");
  assert.equal(await createSlack({ token: "t" }).send(null, "x"), "no_slack_id");
  assert.equal(await createSlack({ token: "t", fetchImpl: async () => ({ json: async () => ({ ok: false, error: "channel_not_found" }) }) }).send("U1", "x"), "failed: channel_not_found");
});

test("chạy thật qua HTTP: nhắn, trạm nhận dưới 2 giây, trả lời; chặn khi thiếu khoá", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-http-"));
  const port = 18790 + Math.floor(Math.random() * 1000);
  const { deskby, server, baseUrl } = await start({ dbPath: join(dir, "a.db"), env: { DESKBY_PORT: String(port) }, graceMs: 200 });
  const stop = new AbortController();
  t.after(async () => {
    stop.abort();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    deskby.close();
    deskby.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  deskby.addMember({ id: "an", name: "An", admin: true });
  const code = deskby.addMember({ id: "binh", name: "Bình" });
  runStation({ deskby: baseUrl, key: deskby.newStationKey("an"), engine: "fake", share: [], timeoutSec: 30, delayMs: 10 }, { signal: stop.signal, log() {}, workdir: join(tmpdir(), "deskby-test") });
  await until(() => deskby.view("an").me.agent.state === "ready");

  const call = async (path, body, token) => {
    const res = await fetch(`${baseUrl}${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  assert.equal((await call("/api/state")).status, 401);
  assert.equal((await call("/station/events")).status, 401);
  assert.equal((await call("/api/login", { code: "sai" })).status, 401);
  assert.equal((await call("/api/login", { demo: "an" })).status, 401);
  const { body: { token } } = await call("/api/login", { code });
  assert.equal((await call("/api/members", { id: "abc", name: "x" }, token)).status, 403);
  const { body: { id } } = await call("/api/rooms", { name: "p", memberIds: ["an"] }, token);
  deskby.setAgentJoined("an", id, true);
  const started = Date.now();
  await call(`/api/rooms/${id}/messages`, { text: "alo" }, token);
  const reply = await until(async () => (await call(`/api/rooms/${id}`, null, token)).body.messages.find((m) => m.role === "agent"));
  assert.match(reply.text, /alo/);
  assert.ok(Date.now() - started < 2000);
  assert.equal((await fetch(baseUrl)).status, 200);
  assert.equal((await fetch(`${baseUrl}/..%2f.env`)).status, 404);
});

test("trợ lí Gemini: gửi kèm tài liệu, che khoá cả lúc gửi và lúc trả lời, đổi model dự phòng, báo hết quota", async () => {
  const job = { room: "p", owner: "An", requester: "Bình", text: "bản nào?", history: [], others: [] };
  const bodies = [];
  const out = { kind: "answer", text: "0.69.9, token: abcdef123", situation: "", suggestion: "", call_agent: "", call_text: "" };
  const a = createAssistant({ apiKey: "k", fetchImpl: async (url, init) => {
    bodies.push(JSON.parse(init.body));
    if (bodies.length === 1) return { ok: false, status: 503 };
    return { ok: true, json: async () => ({ steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text: JSON.stringify(out) }] }] }) };
  } });
  const r = await a.answer(job, [{ name: "a.md", text: "bản 0.69.9" }]);
  assert.equal(r.text, "0.69.9, token: [đã che]");
  assert.notEqual(bodies[0].model, bodies[1].model);
  assert.match(bodies[0].input, /bản 0\.69\.9/);
  assert.equal(bodies[0].store, false);
  await a.answer(job, []);
  assert.match(bodies[2].system_instruction, /chưa đưa tài liệu nào/);
  assert.equal((await createAssistant({ apiKey: "k", fetchImpl: async () => ({ ok: false, status: 429 }) }).answer(job, [])).error, "quota");
  assert.match(await checkKey("ngắn"), /không đúng dạng/);
  assert.equal(await checkKey("a".repeat(39), async () => ({ ok: true })), null);
});

test("chưa có folder tri thức: bản chép rỗng, không lấy nhầm thư mục đang chạy, lời dặn bảo hỏi chủ", (t) => {
  const target = mkdtempSync(join(tmpdir(), "deskby-rong-"));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  shareKnowledge("", [], target, []);
  assert.deepEqual(readdirSync(target), []);
  const { rules } = buildPrompt({ owner: "An", others: [], history: [], room: "x", requester: "Bình", text: "?" }, { whole: true, hasKnowledge: false });
  assert.match(rules, /chưa chọn folder tri thức/);
  assert.doesNotMatch(rules, /là bản chép repo tri thức/);
});
