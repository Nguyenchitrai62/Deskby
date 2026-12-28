import { createServer } from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../lib/db.mjs";
import { Deskby } from "../lib/deskby.mjs";
import { createSlack } from "../lib/slack.mjs";
import { createApp } from "../server.mjs";
import { maskResult, shareKnowledge } from "../../plugins/deskby/server/station.mjs";
import { cleanPath, insidePath, listFolder } from "../../plugins/deskby/server/folders.ts";
import { parseHumanBlocks, parseInline } from "../../plugins/deskby/shared/format.ts";
import { DeskbyLink, parseLink, reachOf } from "../../plugins/deskby/server/link.ts";

const until = async (check, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const value = await check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("đợi quá lâu");
};
const KEY = `KGAT_${"a".repeat(24)}`;

function makeRepo(dir) {
  const repo = join(dir, "repo");
  for (const d of ["kien-thuc/rieng", ".git"]) mkdirSync(join(repo, d), { recursive: true });
  for (const [f, text] of [["AGENTS.md", `chào, khoá là ${KEY}`], [KEY, ""], [".env", "A=1"], [".git/config", "x"], ["kien-thuc/rieng/nguoi.md", "nhận xét"], ["kien-thuc/a.md", "a"]]) writeFileSync(join(repo, f), text);
  writeFileSync(join(repo, "anh.png"), Buffer.from([1, 0, 2]));
  return repo;
}

test("cả repo trừ phần giấu, file khoá và khoá nằm trong chữ", () => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-"));
  const out = join(dir, "out");
  shareKnowledge(makeRepo(dir), ["."], out, ["kien-thuc/rieng"]);
  assert.equal(readFileSync(join(out, "AGENTS.md"), "utf8"), "chào, khoá là [đã che]");
  assert.ok(existsSync(join(out, "kien-thuc/a.md")));
  for (const gone of [KEY, ".env", ".git", "kien-thuc/rieng", "anh.png"]) assert.ok(!existsSync(join(out, gone)), gone);
  assert.throws(() => shareKnowledge(join(dir, "repo"), ["."], out, ["go-sai.md"]), /Không thấy mục cần giấu/);
  assert.deepEqual(maskResult({ kind: "answer", text: `đây: ${KEY}`, call: { id: "a", text: KEY } }), { kind: "answer", text: "đây: [đã che]", call: { id: "a", text: "[đã che]" } });
  rmSync(dir, { recursive: true, force: true });
});

test("ô máy chủ nhận địa chỉ, link mời, link riêng, link thêm thiết bị; lạ thì từ chối", () => {
  assert.deepEqual(parseLink("https://o.vn/#moi-moi_ab"), { url: "https://o.vn", invite: "moi_ab" });
  assert.deepEqual(parseLink("http://o.vn:1/#vao-nguoi_ab"), { url: "http://o.vn:1", code: "nguoi_ab" });
  assert.deepEqual(parseLink("https://o.vn/#may-K7QD-3MXP"), { url: "https://o.vn", device: "K7QD-3MXP" });
  assert.deepEqual(parseLink("Vào phòng giúp mình: https://o.vn/#moi-moi_ab."), { url: "https://o.vn", invite: "moi_ab" });
  assert.deepEqual(parseLink('"phong.o.vn"'), { url: "https://phong.o.vn" });
  assert.deepEqual(parseLink(" phong.o.vn/ "), { url: "https://phong.o.vn" });
  assert.deepEqual(parseLink("https://o.vn/#phong-3"), { url: "https://o.vn" });
  assert.deepEqual(parseLink("192.168.1.9:8790"), { url: "http://192.168.1.9:8790" });
  for (const bad of ["moi_ab", "", "xin chào", "ftp://o.vn"]) assert.throws(() => parseLink(bad), /chưa phải địa chỉ/);
});

test("hai máy: vào bằng link, nhắn, agent trả lời, báo tin, mất server thì tự nối lại", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-"));
  const deskby = new Deskby({ db: openDb(":memory:"), slack: createSlack({}) });
  const listen = (port = 0) => new Promise((ok) => { const s = createApp(deskby); s.listen(port, "127.0.0.1", () => ok(s)); });
  let server = await listen();
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  const code = deskby.addMember({ id: "an", name: "An", admin: true });
  const notices = [];
  const mine = new DeskbyLink({ dataDir: join(dir, "an"), engine: "fake", notify: (n) => notices.push(n) });
  const theirs = new DeskbyLink({ dataDir: join(dir, "binh"), engine: "fake" });
  try {
    assert.equal((await mine.view()).status, "unset");
    await mine.connect(`${url}/#vao-${code}`, "");
    await until(async () => (await mine.view()).status === "online");
    const roomId = deskby.createRoom("an", "Thử", [], { visibility: "hidden" });
    await assert.rejects(mine.saveAgent({ on: true, repo: join(dir, "khong-co"), hidden: [] }), /Không thấy folder/);
    await mine.saveAgent({ on: true, repo: "", hidden: ["thua"] }); // chưa có folder vẫn bật được, và không chép nhầm thư mục đang chạy
    await until(async () => (await mine.view()).agent.status === "ready");
    assert.deepEqual((await mine.view()).agent.hidden, []);
    await mine.saveAgent({ on: true, repo: makeRepo(dir), hidden: ["kien-thuc/rieng"] });
    await until(async () => (await mine.view()).agent.status === "ready");
    deskby.setAgentJoined("an", roomId, true);

    let events = 0;
    theirs.watch(() => { events += 1; });
    assert.equal(await theirs.connect(`${url}/#moi-${deskby.createInvites("an", roomId)[0]}`, "Bình"), roomId);
    await until(async () => (await theirs.view()).status === "online");
    await theirs.request(`/api/rooms/${roomId}/messages`, { text: "server chạy bản nào?" });
    const answer = await until(async () => (await theirs.room(roomId)).messages.find((m) => m.role === "agent"));
    assert.equal(answer.member_id, "an");
    assert.ok(events > 0);
    const heard = await until(() => notices.find((n) => n.body === "Bình: server chạy bản nào?"));
    assert.equal(heard.roomId, roomId);
    assert.ok(!notices.some((n) => n.body.startsWith("Agent của An")));                 // agent của mình thì khỏi báo
    assert.ok(!existsSync(join(dir, "an/tri-thuc/kien-thuc/rieng")));

    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    await until(async () => (await mine.view()).status === "offline");
    server = await listen(port);
    await until(async () => (await mine.view()).status === "online");
    await theirs.request(`/api/rooms/${roomId}/messages`, { text: "còn đó không?" });
    await until(() => notices.find((n) => n.body.includes("còn đó không?")));
  } finally {
    mine.stop();
    theirs.stop();
    deskby.close();
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("server đổi địa chỉ: app tự chuyển theo, link mời dùng địa chỉ mới; địa chỉ mới chưa vào được thì ở lại chỗ cũ", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-doi-"));
  const deskby = new Deskby({ db: openDb(), slack: createSlack({}) });
  const code = deskby.addMember({ id: "an", name: "An", admin: true });
  const roomId = deskby.createRoom("an", "Thử", [], { visibility: "hidden" });
  const serve = async () => {
    const server = createApp(deskby);
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    return { server, url: `http://127.0.0.1:${server.address().port}` };
  };
  const before = await serve(), after = await serve();
  const link = new DeskbyLink({ dataDir: dir, engine: "fake" });
  try {
    deskby.publicUrl = "http://127.0.0.1:9";
    await link.connect(`${before.url}/#vao-${code}`, "");
    await until(async () => (await link.view()).status === "online");
    assert.equal(link.url, before.url);
    link.stop();

    deskby.publicUrl = after.url;
    const again = new DeskbyLink({ dataDir: dir, engine: "fake" });
    again.start();
    await until(() => again.url === after.url);
    await until(async () => (await again.view()).status === "online");
    const made = await again.request(`/api/rooms/${roomId}/invites`, {});
    assert.ok(made.links[0].startsWith(`${after.url}/#moi-moi_`));
    again.stop();
  } finally {
    link.stop();
    deskby.close();
    for (const { server } of [before, after]) { server.closeAllConnections(); server.close(); }
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(["http://127.0.0.1:8790", "http://192.168.1.10:8790", "https://deskby.vn"].map(reachOf), ["machine", "lan", "all"]);
});

/** Một máy chủ thật trên cổng tạm. */
async function serve(options = {}) {
  const deskby = new Deskby({ db: openDb(), slack: createSlack({}), ...options });
  const server = createApp(deskby);
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return { deskby, url: `127.0.0.1:${server.address().port}`, stop() { deskby.close(); server.closeAllConnections(); server.close(); } };
}

test("app mới cài: nhập địa chỉ, đặt tên, thấy phòng; máy thứ hai nhập mã là cùng một người", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-moi-"));
  const { deskby, url, stop } = await serve({ serverPassword: "mo-cua" });
  const notices = [];
  const pc = new DeskbyLink({ dataDir: join(dir, "pc"), engine: "fake", notify: (n) => notices.push(n) });
  const laptop = new DeskbyLink({ dataDir: join(dir, "laptop"), engine: "fake", claimMs: 30, notify: (n) => notices.push(n) });
  try {
    await assert.rejects(pc.check("127.0.0.1:9"), /Không nối được máy chủ/);
    const found = await pc.check(url);
    assert.deepEqual(found, { kind: "server", url: `http://${url}`, password: true });
    await assert.rejects(pc.register(found.url, "Trai", "sai"), /Mật khẩu máy chủ không đúng/);
    await pc.register(found.url, "Trai", "mo-cua");
    await until(async () => (await pc.view()).status === "online");
    const me = (await pc.view()).state.me;
    assert.deepEqual([me.name, me.webOnly], ["Trai", false]);
    const roomId = deskby.createRoom(me.id, "Chung", [], { visibility: "open" });
    deskby.register({ name: "Nam", serverPassword: "mo-cua" });
    deskby.createRoom("nam", "Của Nam");
    assert.deepEqual((await pc.directory()).rooms.map((r) => [r.name, r.kind]), [["Của Nam", "ask"]]);

    const { link } = await pc.request("/api/devices/code", {});
    const device = await laptop.check(link);
    assert.deepEqual([device.kind, device.look.name, device.look.merge], ["device", "Trai", false]);
    await laptop.claim(device.url, device.code, "theirs", "Trai");
    assert.deepEqual((await laptop.view()).claiming, { name: "Trai" });
    await until(() => notices.find((n) => /xin dùng tài khoản/.test(n.title)));
    const [request] = (await pc.view()).state.links;
    await pc.request(`/api/devices/requests/${request.id}`, { accept: true });
    await until(async () => (await laptop.view()).status === "online");
    const view = await laptop.view();
    assert.deepEqual([view.claiming, view.state.me.id, view.state.rooms.map((r) => r.id)], [null, me.id, [roomId]]);
    assert.equal((await laptop.devices()).devices.length, 2);

    // Tắt báo tin là chuyện của tài khoản, nên máy nào cũng theo.
    await pc.request(`/api/rooms/${roomId}/mute`, { muted: true });
    assert.deepEqual((await laptop.view()).muted, [roomId]);
    await laptop.leaveServer();
    assert.deepEqual([(await laptop.view()).status, deskby.devices(me.id).length], ["unset", 1]);
  } finally { pc.stop(); laptop.stop(); stop(); rmSync(dir, { recursive: true, force: true }); }
});

test("hai máy đều có tài khoản: gộp xong máy kia vẫn vào bằng khoá cũ, thấy phòng của cả hai", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-gop-"));
  const { deskby, url, stop } = await serve();
  const a = new DeskbyLink({ dataDir: join(dir, "a"), engine: "fake" }), b = new DeskbyLink({ dataDir: join(dir, "b"), engine: "fake", claimMs: 30 });
  try {
    await a.register(`http://${url}`, "Trai", ""); await b.register(`http://${url}`, "Nam", "");
    deskby.createRoom("trai", "Một"); deskby.createRoom("nam", "Hai");
    const { code } = await a.request("/api/devices/code", {});
    const look = await b.lookDevice(`http://${url}`, code);
    assert.deepEqual([look.merge, look.mine.name], [true, "Nam"]);
    await b.claim(`http://${url}`, code, "mine", "Trai");
    await until(async () => (await a.view()).state.links.length === 1);
    await a.request(`/api/devices/requests/${(await a.view()).state.links[0].id}`, { accept: true });
    await until(async () => { const v = await b.view(); return !v.claiming && v.state?.rooms.length === 2; });
    assert.deepEqual([(await a.view()).state.me.name, (await b.view()).state.me.id], ["Nam", "trai"]);
  } finally { a.stop(); b.stop(); stop(); rmSync(dir, { recursive: true, force: true }); }
});

test("địa chỉ không phải máy chủ Deskby, hoặc máy chủ khác đời, thì báo rõ", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-la-"));
  const link = new DeskbyLink({ dataDir: dir, engine: "fake" });
  const answer = async (body, expected) => {
    const server = createServer((_, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(body)); });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    await assert.rejects(link.check(`127.0.0.1:${server.address().port}`), expected);
    server.closeAllConnections(); server.close();
  };
  try {
    await answer({ hello: "world" }, /không phải máy chủ phòng/);
    await answer({ deskby: true, api: 99 }, /cập nhật Deskby trên máy này/);
    await answer({ deskby: true, api: 1 }, /Nhờ người giữ máy chủ cập nhật/);
  } finally { link.stop(); rmSync(dir, { recursive: true, force: true }); }
});

test("chọn folder trên máy: bỏ ngoặc kép, liệt kê, báo rõ khi không có", async (t) => {
  assert.equal(cleanPath(' "F:\\du-an\\tri thuc" '), "F:\\du-an\\tri thuc");
  const dir = mkdtempSync(join(tmpdir(), "deskby-folder-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["b", "a", ".git", "node_modules"]) mkdirSync(join(dir, name));
  writeFileSync(join(dir, "ghi-chu.md"), "x");
  const view = await listFolder(`"${dir}"`, true);
  assert.deepEqual([view.path, view.folders.map((e) => e.name), view.files.map((e) => e.name)], [dir, ["a", "b"], ["ghi-chu.md"]]);
  assert.deepEqual((await listFolder(dir, false)).files, []);
  assert.equal(insidePath(dir, join(dir, "a", "x.md")), "a/x.md");
  assert.equal(insidePath(dir, "a/x.md"), "a/x.md");
  await assert.rejects(listFolder(join(dir, "khong-co"), false), /Không thấy folder/);
  const home = await listFolder("", false);
  assert.ok(home.parent === null && home.folders.length >= 1);
});

test("agent được dùng máy: phòng thường thì có, phòng Mở thì không; nhật ký chỉ nằm trên máy chủ nhân", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-may-"));
  const deskby = new Deskby({ db: openDb(":memory:") });
  const server = createApp(deskby).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const url = `http://127.0.0.1:${server.address().port}`;
  const code = deskby.addMember({ id: "an", name: "An", admin: true });
  const code2 = deskby.addMember({ id: "binh", name: "Bình" });
  const mine = new DeskbyLink({ dataDir: join(dir, "an"), engine: "fake" });
  const theirs = new DeskbyLink({ dataDir: join(dir, "binh"), engine: "fake" });
  t.after(() => { mine.stop(); theirs.stop(); server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });
  await mine.connect(`${url}/#vao-${code}`, "");
  await theirs.connect(`${url}/#vao-${code2}`, "");
  await mine.saveAgent({ on: true, repo: "", hidden: [], access: "machine", hosts: ["gpu"] });
  await until(async () => (await mine.view()).agent.status === "ready");
  for (const visibility of ["hidden", "open"]) {
    const room = deskby.createRoom("an", `Phòng ${visibility}`, ["binh"], { visibility });
    deskby.setAgentJoined("an", room, true);
    await theirs.request(`/api/rooms/${room}/messages`, { text: "@agent-an xem giúp máy còn chỗ không" });
    await until(async () => mine.runs.list().some((r) => r.room === `Phòng ${visibility}` && r.status === "done"));
  }
  const [open, hidden] = mine.runs.list();
  assert.deepEqual([open.machine, hidden.machine], [false, true]);
  const full = mine.runs.get(hidden.id);
  assert.deepEqual([full.requester, full.count, full.steps[0].tool, full.steps[0].output], ["Bình", 1, "Read", "máy: gpu"]);
  assert.equal(mine.runs.get(open.id).steps[0].output, "chỉ folder");
  assert.match(full.answer, /Mình đã nhận/);
  assert.equal(theirs.runs.list().length, 0);
  assert.equal(new DeskbyLink({ dataDir: join(dir, "an"), engine: "fake" }).runs.list().length, 2); // mở lại app vẫn còn
});

test("tin người viết ở phòng dựng chữ đậm, nghiêng, gạch, mã, tên agent và link mà không làm hỏng mã hay phép nhân", () => {
  assert.deepEqual(parseInline("Xem **phần đậm** và **bản 0.0.4** nhé"), [
    { kind: "text", text: "Xem " },
    { kind: "bold", children: [{ kind: "text", text: "phần đậm" }] },
    { kind: "text", text: " và " },
    { kind: "bold", children: [{ kind: "text", text: "bản 0.0.4" }] },
    { kind: "text", text: " nhé" },
  ]);
  assert.deepEqual(parseInline("Mã `**không đậm**` và **xem `file.ts` cùng @agent-trai**"), [
    { kind: "text", text: "Mã " },
    { kind: "code", text: "**không đậm**" },
    { kind: "text", text: " và " },
    {
      kind: "bold",
      children: [
        { kind: "text", text: "xem " },
        { kind: "code", text: "file.ts" },
        { kind: "text", text: " cùng " },
        { kind: "mention", text: "@agent-trai" },
      ],
    },
  ]);
  assert.deepEqual(parseInline("Chữ *nghiêng*, ~~bỏ đi~~ và https://deskby.vn/a."), [
    { kind: "text", text: "Chữ " },
    { kind: "italic", children: [{ kind: "text", text: "nghiêng" }] },
    { kind: "text", text: ", " },
    { kind: "strike", children: [{ kind: "text", text: "bỏ đi" }] },
    { kind: "text", text: " và " },
    { kind: "link", text: "https://deskby.vn/a" },
    { kind: "text", text: "." },
  ]);
  assert.deepEqual(parseInline("Tính 2*3*4 và foo__bar__baz hoặc ** cách **"), [
    { kind: "text", text: "Tính 2*3*4 và foo__bar__baz hoặc ** cách **" },
  ]);
  assert.deepEqual(parseHumanBlocks("Đầu **đậm**\n```ts\nconst a = 1;\n```\nCuối"), [
    { kind: "text", text: "Đầu **đậm**" },
    { kind: "code", text: "const a = 1;" },
    { kind: "text", text: "Cuối" },
  ]);
});
