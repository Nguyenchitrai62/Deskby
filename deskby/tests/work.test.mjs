import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { openDb } from "../lib/db.mjs";
import { Deskby } from "../lib/deskby.mjs";
import { createApp } from "../server.mjs";
import { AppUpdates } from "../../plugins/deskby/server/app-update.ts";
import { Updater } from "../../plugins/deskby/shared/updater.ts";
import { isLimitError, parseReset } from "../../plugins/deskby/server/limits.ts";
import { Startup } from "../../plugins/deskby/server/startup.ts";
import { AutoResume, RESUME_TEXT } from "../../plugins/deskby/server/resume.ts";
import { NOTHING, Schedule } from "../../plugins/deskby/server/schedule.ts";
import { describeRule, nextRun, parseRule, titleOf } from "../../plugins/deskby/shared/rule.ts";

/** Mã app máy tính nằm ở kho app; máy nào không có kho đó thì bỏ qua bài này. */
const DESKTOP = fileURLToPath(new URL("../../deskby-desktop/ban-moi.cjs", import.meta.url));
const dirOf = (t) => { const dir = mkdtempSync(join(tmpdir(), "deskby-viec-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const until = async (check) => { for (let i = 0; i < 400; i++) { if (check()) return; await new Promise((r) => setTimeout(r, 5)); } throw new Error("đợi quá lâu"); };
const LIMIT = { kind: "failed", error: { code: "rate_limit", message: "You've hit your session limit · resets 5:20pm (Asia/Singapore)" } };

test("đọc giờ mở lại hạn mức của Claude và Codex", () => {
  const now = Date.UTC(2026, 11, 25, 8, 0); // 16:00 ở Singapore
  assert.equal(parseReset(LIMIT.error.message, now), Date.UTC(2026, 11, 25, 9, 20));
  assert.equal(parseReset("You've hit your limit · resets 3am (Asia/Saigon)", now), Date.UTC(2026, 11, 25, 20, 0));
  assert.equal(parseReset("weekly limit · resets Dec 28 at 9am (Asia/Saigon)", now), Date.UTC(2026, 11, 28, 2, 0));
  assert.equal(parseReset("resets Jan 2, 9am (Asia/Saigon)", now), Date.UTC(2027, 0, 2, 2, 0));
  assert.equal(parseReset("You've hit your usage limit. Try again in 2 hours 5 minutes.", now), now + 125 * 60000);
  assert.equal(parseReset("try again in 3 days 4 hours", now), now + 76 * 36e5);
  assert.equal(parseReset("Too many requests", now), null);
  assert.ok(isLimitError("usageLimitExceeded", "") && isLimitError(undefined, "You've hit your weekly limit"));
  assert.ok(!isLimitError("server_error", "Prompt is too long") && !isLimitError(undefined, "generate the report"));
});

function resumeSetup(t, over = {}) {
  let now = Date.UTC(2026, 11, 25, 8, 0);
  const sent = [], notes = [];
  const options = { dataDir: over.dir ?? dirOf(t), agents: { status: async () => "error", send: async (id, text) => { sent.push([id, text]); } }, notify: (n) => notes.push(n), changed() {}, now: () => now, ...over };
  const r = new AutoResume(options);
  t.after(() => r.stop());
  return { r, sent, notes, options, tick: (ms) => { now += ms; } };
}
const chat = { id: "a", title: "Train", parentAgentId: null };

test("hết hạn mức: hẹn giờ, tới giờ bảo làm tiếp, xong thì thôi hẹn", async (t) => {
  const { r, sent, notes } = resumeSetup(t);
  r.onTurnEnd(chat, LIMIT);
  assert.equal(r.view().waiting.a.at, Date.UTC(2026, 11, 25, 9, 21));
  assert.equal(notes[0].title, "Hết hạn mức");
  const settled = r.settled("a");
  await r.runNow("a");
  assert.deepEqual(sent, [["a", RESUME_TEXT]]);
  assert.ok(r.isWaiting("a"));
  r.onTurnEnd(chat, { kind: "completed" });
  assert.ok(!r.isWaiting("a"));
  assert.equal(await settled, true);
});

test("người dùng tự nhắn tiếp, agent con, lỗi khác, hoặc đã tắt: không tự chạy", (t) => {
  const { r } = resumeSetup(t);
  r.onTurnEnd(chat, LIMIT);
  r.onTurnEnd(chat, { kind: "completed" });
  assert.ok(!r.isWaiting("a"));
  r.onTurnEnd({ ...chat, parentAgentId: "me" }, LIMIT);
  r.onTurnEnd(chat, { kind: "failed", error: { message: "Prompt is too long" } });
  assert.ok(!r.isWaiting("a"));
  r.setEnabled(false);
  r.onTurnEnd(chat, LIMIT);
  assert.ok(!r.isWaiting("a"));
});

test("chạy lại vẫn hết hạn mức thì hẹn tiếp, không báo lặp; máy khởi động lại vẫn nhớ", async (t) => {
  const { r, notes, options, tick } = resumeSetup(t);
  r.onTurnEnd(chat, LIMIT);
  tick(2 * 36e5);
  await r.runNow("a");
  r.onTurnEnd(chat, { kind: "failed", error: { code: "rate_limit", message: "limit" } });
  assert.deepEqual([r.view().waiting.a.tries, r.view().waiting.a.exact], [1, false]);
  assert.equal(notes.filter((n) => n.title === "Hết hạn mức").length, 1);
  const again = new AutoResume(options);
  assert.ok(again.isWaiting("a"));
});

test("việc nền đánh thức chat lúc chờ hạn mức thì vẫn giữ hẹn", async (t) => {
  let status = "running";
  const { r, sent, options, tick } = resumeSetup(t);
  options.agents.status = async () => status;
  r.onTurnEnd(chat, LIMIT);
  tick(2 * 36e5);
  await r.runNow("a");
  assert.deepEqual(sent, [], "đang chạy thì không chen vào");
  assert.ok(r.isWaiting("a"), "nhưng không được quên");
  status = "idle";
  await r.runNow("a");
  assert.equal(sent.length, 1);
});

test("chat đã cất thì bỏ hẹn, không gửi gì", async (t) => {
  const { r, sent } = resumeSetup(t, { agents: { status: async () => null, send: async () => { throw new Error("không được gửi"); } } });
  r.onTurnEnd(chat, LIMIT);
  await r.runNow("a");
  assert.ok(!r.isWaiting("a") && sent.length === 0);
});

test("đọc giờ giấc trong câu tiếng Việt", () => {
  const say = (s) => { const r = parseRule(s); return r && describeRule(r); };
  assert.equal(say("Mỗi sáng 8h30 xem log train đêm qua"), "Mỗi ngày lúc 8:30");
  assert.equal(say("mỗi sáng xem log"), "Mỗi ngày lúc 8:00");
  assert.equal(say("Cứ 2 tiếng kiểm tra server web"), "Mỗi 2 giờ");
  assert.equal(say("mỗi 30 phút xem CI"), "Mỗi 30 phút");
  assert.equal(say("Thứ 6 lúc 17h tóm tắt việc trong tuần"), "Thứ 6 lúc 17:00");
  assert.equal(say("thứ 2 và thứ 5 lúc 9 giờ rưỡi"), "Thứ 2, thứ 5 lúc 9:30");
  assert.equal(say("ngày làm việc 9h báo cáo"), "Thứ 2 đến thứ 6 lúc 9:00");
  assert.equal(say("chủ nhật 8h tối dọn log"), "Chủ nhật lúc 20:00");
  assert.equal(say("mỗi ngày 7:15 chạy test"), "Mỗi ngày lúc 7:15");
  assert.equal(say("mỗi tối 8h gửi báo cáo tới Bình"), "Mỗi ngày lúc 20:00");
  assert.equal(say("mỗi sáng 9h xem việc tới hạn"), "Mỗi ngày lúc 9:00");
  assert.equal(say("các ngày trong tuần 8h xem mail"), "Thứ 2 đến thứ 6 lúc 8:00");
  assert.equal(say("kiểm tra file a.pdf giúp mình"), null);
});

test("tên lịch bỏ phần giờ giấc ở đầu câu", () => {
  assert.equal(titleOf("Mỗi sáng 8h30 xem log train đêm qua"), "Xem log train đêm qua");
  assert.equal(titleOf("Cứ 2 tiếng kiểm tra server web"), "Kiểm tra server web");
  assert.equal(titleOf("Thứ 2 đến thứ 6 lúc 9 giờ rưỡi, báo cáo"), "Báo cáo");
  assert.equal(titleOf("Tổng hợp việc mỗi tối 8h"), "Tổng hợp việc mỗi tối 8h");
  assert.equal(titleOf("ngày công của tôi"), "Ngày công của tôi");
});

test("lần chạy kế tiếp: đúng ngày trong tuần, lỡ giờ hôm nay thì sang ngày sau", () => {
  const fri = new Date(2026, 11, 25, 10, 0).getTime();
  assert.equal(nextRun({ type: "at", hour: 9, minute: 0, days: [] }, fri, null), new Date(2026, 11, 26, 9, 0).getTime());
  assert.equal(nextRun({ type: "at", hour: 17, minute: 0, days: [5] }, fri, null), new Date(2026, 11, 25, 17, 0).getTime());
  assert.equal(nextRun({ type: "at", hour: 9, minute: 0, days: [1, 2, 3, 4, 5] }, fri, null), new Date(2026, 11, 28, 9, 0).getTime());
  assert.equal(nextRun({ type: "every", minutes: 60 }, fri, null), fri + 36e5);
});

function scheduleSetup(t, over = {}) {
  const calls = [], notes = [];
  const dir = over.dir ?? dirOf(t);
  const reply = { status: "idle", text: "Loss 0,42", error: null };
  const runner = { create: async (job, prompt) => { calls.push(["tạo", prompt]); return `c${calls.length}`; }, exists: async () => true, send: async (id, prompt) => { calls.push(["gửi", id, prompt]); }, wait: async () => ({ ...reply }), ...over.runner };
  const s = new Schedule({ dataDir: dir, runner, notify: (n) => notes.push(n), changed() {}, limits: over.limits ?? { isWaiting: () => false, settled: async () => false }, ...(over.now && { now: over.now }) });
  t.after(() => s.stop());
  const job = (extra = {}) => s.saveJob({ id: null, title: "", prompt: "Xem log train", rule: { type: "every", minutes: 60 }, cwd: dir, place: "web-app", provider: "claude/opus", modeId: null, sameChat: true, quiet: false, ...extra });
  return { s, calls, notes, reply, job, dir };
}

test("chạy lịch: kết quả nằm ngay trong lịch, lần sau nối tiếp cùng chat, có báo tin", async (t) => {
  const { s, calls, notes, job } = scheduleSetup(t);
  const id = job();
  await s.run(id).done;
  await s.run(id).done;
  assert.deepEqual(calls.map((c) => c[0]), ["tạo", "gửi"]);
  const [run] = s.list()[0].runs;
  assert.deepEqual([run.status, run.text, run.agentId, notes.length], ["done", "Loss 0,42", "c1", 2]);
  assert.equal(notes[0].title, "Xem log train");
  assert.match(calls[0][1], /Làm ngay một lần, đừng tạo lịch/);
});

test("chỉ báo khi có chuyện: không có gì thì im lặng", async (t) => {
  const { s, notes, reply, job } = scheduleSetup(t);
  const id = job({ quiet: true });
  reply.text = `**${NOTHING}**`;
  await s.run(id).done;
  assert.deepEqual([s.list()[0].runs[0].status, notes.length], ["quiet", 0]);
  reply.text = "Server web đầy ổ";
  await s.run(id).done;
  assert.equal(notes.length, 1);
});

test("hết hạn mức giữa chừng: chờ rồi lấy kết quả sau khi chạy tiếp", async (t) => {
  let waiting = true, open;
  const replies = [{ status: "error", text: "", error: "limit" }, { status: "idle", text: "xong", error: null }];
  const { s, job } = scheduleSetup(t, { runner: { wait: async () => replies.shift() }, limits: { isWaiting: () => waiting, settled: () => new Promise((ok) => { open = ok; }) } });
  const { done } = s.run(job());
  await until(() => open);
  assert.equal(s.list()[0].runs[0].status, "waiting");
  waiting = false;
  open(true);
  await done;
  assert.deepEqual([s.list()[0].runs[0].status, s.list()[0].runs[0].text], ["done", "xong"]);
});

test("máy tắt lỡ giờ: mới lỡ thì chạy bù, lỡ quá lâu thì đợi lần sau; folder sai thì báo ngay", (t) => {
  let now = new Date(2026, 11, 25, 7, 0).getTime();
  const first = scheduleSetup(t, { now: () => now });
  first.job({ rule: { type: "at", hour: 8, minute: 0, days: [] } });
  assert.throws(() => first.job({ cwd: join(first.dir, "khong-co") }), /Không thấy folder/);
  first.s.stop();
  now = new Date(2026, 11, 25, 9, 0).getTime();
  const soon = scheduleSetup(t, { now: () => now, dir: first.dir }).s;
  soon.start();
  assert.equal(soon.list()[0].nextAt, now + 10000);
  soon.stop();
  now = new Date(2026, 11, 28, 9, 0).getTime();
  const late = scheduleSetup(t, { now: () => now, dir: first.dir }).s;
  late.start();
  assert.equal(late.list()[0].nextAt, new Date(2026, 11, 29, 8, 0).getTime());
});

test("bản app mới: máy dựng app dùng file của mình, máy khác lấy từ server Deskby, file sai thì bỏ", async (t) => {
  const dir = dirOf(t), note = join(dir, "ban-moi.json"), file = join(dir, "a.apk");
  const body = Buffer.alloc(900 * 1024, "xyz");
  const read = (u, build) => { const parts = []; for (let at = 0; at < body.length;) { const p = u.part(build, at); parts.push(Buffer.from(p.data, "base64")); at = p.next; } return Buffer.concat(parts); };
  writeFileSync(file, body);
  writeFileSync(note, JSON.stringify({ build: 5, file, size: body.length, notes: "a" }));
  const own = new AppUpdates({ dir: join(dir, "1"), home: dir, web: () => assert.fail("không được hỏi GitHub"), remote: { get: () => assert.fail("không được hỏi server") } });
  assert.deepEqual(await own.latest(), { build: 5, size: body.length, notes: "a" });
  assert.ok(read(own, 5).equals(body));
  assert.throws(() => own.part(4, 0), /bản mới hơn/);

  let sha256 = "sai", loads = 0;
  const remote = { get: async (path) => { if (path === "/api/app") return Response.json({ latest: { build: 6, size: body.length, notes: "b", sha256 } }); loads += 1; return new Response(body); } };
  const other = new AppUpdates({ dir: join(dir, "2"), home: join(dir, "khong-co"), web: async () => { throw new Error("không có mạng ngoài"); }, remote });
  assert.equal(await other.latest(), null);
  sha256 = createHash("sha256").update(body).digest("hex");
  assert.equal((await other.latest()).build, 6);
  assert.ok(read(other, 6).equals(body));
  await other.latest();
  assert.equal(loads, 2); // có rồi thì không tải lại
});

test("bản app mới lấy từ GitHub Releases, không cần máy chủ phòng; tải lâu thì báo ở lần hỏi sau", async (t) => {
  const dir = dirOf(t), body = Buffer.alloc(500 * 1024, "gh"), asked = [];
  const release = { version: "0.0.9", build: 30, notes: "mới", windows: { file: "Deskby-Setup-0.0.9.exe", size: body.length, sha256: createHash("sha256").update(body).digest("hex") } };
  let open;
  const gate = new Promise((done) => { open = done; });
  const web = async (url) => { asked.push(url); if (url.endsWith(".json")) return Response.json(release); await gate; return new Response(body); };
  const remote = { get: async () => { throw new Error("Chưa vào máy chủ phòng nào"); } };
  const u = new AppUpdates({ dir, home: join(dir, "khong-co"), remote, web, wait: 30 });
  assert.equal(await u.latest("windows"), null);
  open();
  for (let i = 0; i < 100 && !(await u.latest("windows")); i++);
  assert.deepEqual(await u.latest("windows"), { build: 30, size: body.length, notes: "mới", sha256: release.windows.sha256 });
  assert.equal(asked.filter((url) => url.endsWith(".exe")).join(), "https://github.com/Nguyenchitrai62/Deskby/releases/download/v0.0.9/Deskby-Setup-0.0.9.exe");
  assert.equal(await u.latest("android"), null);
  release.build = 31;
  release.windows.file = "../../khac.exe";
  assert.equal((await u.latest("windows")).build, 30);
});

test("giao diện app máy tính: lấy bản mới nhất lúc mở, dọn bản cũ, máy thường thì dùng bản đi kèm", (t) => {
  const { chooseWeb } = createRequire(import.meta.url)("../../deskby-desktop/giao-dien.cjs");
  const dir = dirOf(t), home = join(dir, "home"), bundled = join(dir, "app");
  const make = (at, build) => { mkdirSync(at, { recursive: true }); writeFileSync(join(at, "index.html"), ""); writeFileSync(join(at, "ban.json"), JSON.stringify({ build })); };
  make(bundled, 10);
  assert.equal(chooseWeb(home, bundled), bundled);
  make(join(home, "web"), 9);
  assert.equal(chooseWeb(home, bundled), bundled);
  for (const n of [9, 11, 12]) make(join(home, `web-${n}`), n);
  mkdirSync(join(home, "web-13")); // chép dở
  mkdirSync(join(home, "web-moi"));
  assert.equal(chooseWeb(home, bundled), join(home, "web-12"));
  assert.deepEqual(readdirSync(home).sort(), ["web-12", "web-moi"]);
});

/** Đường đi thật của bản máy tính: server Deskby → máy chạy Paseo → từng mẩu vào app → soát mã băm. */
test("app máy tính tải bản mới: đứt giữa chừng tải tiếp, file hỏng thì bỏ, đúng mã băm mới cho cài", { skip: !existsSync(DESKTOP) }, async (t) => {
  const { NewVersion } = createRequire(import.meta.url)(DESKTOP);
  const dir = dirOf(t), appDir = join(dir, "server"), body = Buffer.alloc(1300 * 1024, "Deskby");
  const sha256 = createHash("sha256").update(body).digest("hex");
  mkdirSync(appDir);
  writeFileSync(join(appDir, "Deskby-Setup.exe"), body);
  writeFileSync(join(appDir, "ban-moi-windows.json"), JSON.stringify({ build: 12, size: body.length, notes: "mới", sha256 }));
  const deskby = new Deskby({ db: openDb(":memory:") });
  deskby.addMember({ id: "an", name: "An" });
  const server = createApp(deskby, { appDir }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const at = `http://127.0.0.1:${server.address().port}`, headers = { authorization: `Bearer ${deskby.openSession("an")}` };
  const remote = { get: (path) => fetch(at + path, { headers }) };
  assert.equal((await fetch(`${at}/api/app/windows/12`)).status, 401);
  assert.equal((await remote.get("/api/app/windows/11")).status, 404);
  assert.deepEqual(await (await remote.get("/api/app")).json(), { latest: null }); // điện thoại không lẫn với máy tính
  const direct = await fetch(`${at}/Deskby-Setup.exe`);
  assert.equal(direct.headers.get("content-disposition"), 'attachment; filename="Deskby-Setup.exe"');
  assert.ok(Buffer.from(await direct.arrayBuffer()).equals(body));

  const paseo = new AppUpdates({ dir: join(dir, "paseo"), home: join(dir, "khong-co"), web: async () => new Response("", { status: 404 }), remote });
  const latest = await paseo.latest("windows");
  assert.deepEqual(latest, { build: 12, size: body.length, notes: "mới", sha256 });
  const store = new NewVersion(join(dir, "app")), log = [];
  const app = {
    prepare: async (b) => store.prepare(b), append: async (d) => store.append(d), discard: async () => store.discard(), verify: (s) => store.verify(s),
    finish: async (ready) => { log.push(ready); }, pause: async () => {}, install: async () => { log.push(await store.ready()); },
  };
  const asked = [];
  let broken = false;
  const part = async ({ build, offset }) => { asked.push(offset); if (offset && !broken) { broken = true; throw new Error("Mất kết nối"); } return paseo.part(build, offset, "windows"); };
  const u = new Updater(app);
  await u.offer(latest, part);
  await u.install();
  assert.deepEqual([u.state.phase, log], ["ready", [true, store.file]]);
  assert.equal(asked[1], asked[2]);
  assert.ok(readFileSync(store.file).equals(body));

  asked.length = 0; // mở lại app: nhận ra file đã đủ, không tải, không hỏi lại
  const again = new Updater(app);
  await again.offer(latest, part);
  assert.deepEqual([again.state.phase, asked, log.length], ["ready", [], 2]);

  writeFileSync(store.file, Buffer.alloc(body.length, "hỏng")); // file trên đĩa bị sửa sau khi tải
  assert.equal(await store.ready(), null);
  const fixed = new Updater(app);
  await fixed.offer(latest, part);
  assert.deepEqual([fixed.state.phase, asked[0]], ["ready", 0]);

  const wrong = new Updater(app);
  await wrong.offer({ ...latest, build: 13, sha256: "0".repeat(64) }, ({ offset }) => paseo.part(12, offset, "windows"));
  assert.deepEqual([wrong.state.phase, wrong.state.percent, store.size(), await store.ready()], ["idle", 0, 0, null]);
  assert.ok(wrong.state.error);
  writeFileSync(join(dir, "app", "Deskby-Setup-14.exe"), "x");
  store.clean(13);
  assert.deepEqual(readdirSync(join(dir, "app")), ["Deskby-Setup-14.exe"]);
});

test("điện thoại tải bản mới: đứt mạng tải tiếp chỗ dở, mở lại app không tải lại, 4G thì đợi bấm", async () => {
  const size = 1000, latest = { build: 7, size, notes: "" };
  const phone = { files: new Map(), build: 0, log: [] };
  const app = (metered) => ({
    prepare: async (b) => { phone.build = b; return phone.files.get(b) ?? 0; }, append: async (d) => { const n = (phone.files.get(phone.build) ?? 0) + Number(d); phone.files.set(phone.build, n); return n; },
    discard: async () => { phone.files.delete(phone.build); }, metered: async () => metered, progress: async () => {}, finish: async (r) => { phone.log.push(r); }, pause: async () => {}, install: async () => { phone.log.push("cài"); },
  });
  const asked = [];
  let broken = 0;
  const part = async ({ offset }) => { asked.push(offset); if (offset === 400 && broken < 3) { broken += 1; throw new Error("Mất kết nối"); } const n = Math.min(200, size - offset); return { data: String(n), next: offset + n }; };
  const u = new Updater(app(false));
  await u.offer(latest, part);
  assert.deepEqual(asked, [0, 200, 400, 400, 400, 400, 600, 800]);
  assert.deepEqual([u.state.phase, phone.log], ["ready", [true]]);

  asked.length = 0;
  const reopened = new Updater(app(false));
  await reopened.offer(latest, part);
  await reopened.install();
  assert.deepEqual([reopened.state.phase, asked, phone.log.at(-1)], ["ready", [], "cài"]);

  phone.files.set(7, 600);
  const mobile = new Updater(app(true));
  await mobile.offer(latest, part);
  assert.deepEqual([mobile.state.phase, mobile.state.percent, asked], ["idle", 60, []]);
  await mobile.download();
  assert.deepEqual([mobile.state.phase, asked], ["ready", [600, 800]]);

  let saved = 0; // app bản cũ: không có prepare, vẫn cập nhật được
  const old = new Updater({ begin: async () => { saved = 0; }, append: async (d) => (saved += Number(d)), install: async () => {} });
  await old.offer(latest, part);
  assert.equal(old.state.phase, "idle");
  await old.download();
  assert.deepEqual([old.state.phase, saved], ["ready", size]);
});

test("tự mở cùng Windows: ghi đúng danh sách Startup, hiểu khi bị tắt trong Windows, máy khác thì không đặt", async () => {
  const store = new Map();
  const run = async (verb, key, _v, name, ...rest) => {
    const at = `${key.split("\\").at(-2)}/${name}`;
    if (verb === "query") { if (!store.has(at)) throw new Error("không có"); return store.get(at); }
    if (verb === "add") store.set(at, rest[1] === "REG_BINARY" ? `    ${name}    REG_BINARY    ${rest[3]}` : rest[3]);
    else if (!store.delete(at)) throw new Error("không có");
    return "";
  };
  const s = new Startup({ platform: "win32", exe: "C:\\P\\Deskby.exe", run });
  assert.deepEqual(await s.read(), { on: false });
  await s.set(true);
  assert.equal(store.get("CurrentVersion/vn.trainc.deskby"), '"C:\\P\\Deskby.exe" --an');
  assert.deepEqual(await s.read(), { on: true });
  store.set("StartupApproved/vn.trainc.deskby", "    vn.trainc.deskby    REG_BINARY    0300000090D1");
  assert.deepEqual(await s.read(), { on: false });
  await s.set(true);
  assert.deepEqual(await s.read(), { on: true });
  await s.set(false);
  assert.deepEqual(await s.read(), { on: false });
  assert.ok(store.has("CurrentVersion/vn.trainc.deskby"), "còn mục thì lần mở sau app không tự bật lại");
  assert.equal(await new Startup({ platform: "linux", exe: "/x/Deskby.exe", run }).read(), null);
  assert.equal(await new Startup({ platform: "win32", exe: "C:/node.exe", run }).read(), null);
});
