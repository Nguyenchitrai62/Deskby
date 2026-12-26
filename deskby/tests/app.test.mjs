import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../lib/db.mjs";
import { Office } from "../lib/office.mjs";
import { createSlack } from "../lib/slack.mjs";
import { createApp } from "../server.mjs";
import { maskResult, shareKnowledge } from "../../plugins/paseo-office/server/station.mjs";
import { OfficeLink, parseLink, reachOf } from "../../plugins/paseo-office/server/link.ts";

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
  const dir = mkdtempSync(join(tmpdir(), "office-"));
  const out = join(dir, "out");
  shareKnowledge(makeRepo(dir), ["."], out, ["kien-thuc/rieng"]);
  assert.equal(readFileSync(join(out, "AGENTS.md"), "utf8"), "chào, khoá là [đã che]");
  assert.ok(existsSync(join(out, "kien-thuc/a.md")));
  for (const gone of [KEY, ".env", ".git", "kien-thuc/rieng", "anh.png"]) assert.ok(!existsSync(join(out, gone)), gone);
  assert.throws(() => shareKnowledge(join(dir, "repo"), ["."], out, ["go-sai.md"]), /Không thấy mục cần giấu/);
  assert.deepEqual(maskResult({ kind: "answer", text: `đây: ${KEY}`, call: { id: "a", text: KEY } }), { kind: "answer", text: "đây: [đã che]", call: { id: "a", text: "[đã che]" } });
  rmSync(dir, { recursive: true, force: true });
});

test("đọc link: mời, riêng, mã trần; lạ thì từ chối", () => {
  assert.deepEqual(parseLink("https://o.vn/#moi-moi_ab"), { url: "https://o.vn", invite: "moi_ab" });
  assert.deepEqual(parseLink("http://o.vn:1/#vao-nguoi_ab"), { url: "http://o.vn:1", code: "nguoi_ab" });
  assert.deepEqual(parseLink("nguoi_ab", "http://o.vn"), { url: "http://o.vn", code: "nguoi_ab" });
  for (const bad of ["moi_ab", "https://o.vn/", "https://o.vn/#gi-do"]) assert.throws(() => parseLink(bad));
});

test("hai máy: vào bằng link, nhắn, agent trả lời, báo tin, mất server thì tự nối lại", async () => {
  const dir = mkdtempSync(join(tmpdir(), "office-"));
  const office = new Office({ db: openDb(":memory:"), slack: createSlack({}) });
  const listen = (port = 0) => new Promise((ok) => { const s = createApp(office); s.listen(port, "127.0.0.1", () => ok(s)); });
  let server = await listen();
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  const code = office.addMember({ id: "an", name: "An", admin: true });
  const notices = [];
  const mine = new OfficeLink({ dataDir: join(dir, "an"), engine: "fake", notify: (n) => notices.push(n) });
  const theirs = new OfficeLink({ dataDir: join(dir, "binh"), engine: "fake" });
  try {
    assert.equal((await mine.view()).status, "unset");
    await mine.connect(`${url}/#vao-${code}`, "");
    await until(async () => (await mine.view()).status === "online");
    const roomId = office.createRoom("an", "Thử");
    await assert.rejects(mine.saveAgent({ on: true, repo: join(dir, "khong-co"), hidden: [] }), /Không thấy folder/);
    await mine.saveAgent({ on: true, repo: makeRepo(dir), hidden: ["kien-thuc/rieng"] });
    await until(async () => (await mine.view()).agent.status === "ready");
    office.setAgentJoined("an", roomId, true);

    let events = 0;
    theirs.watch(() => { events += 1; });
    assert.equal(await theirs.connect(`${url}/#moi-${office.createInvite("an", roomId)}`, "Bình"), roomId);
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
    office.close();
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("server đổi địa chỉ: app tự chuyển theo, link mời dùng địa chỉ mới; địa chỉ mới chưa vào được thì ở lại chỗ cũ", async () => {
  const dir = mkdtempSync(join(tmpdir(), "office-doi-"));
  const office = new Office({ db: openDb(), slack: createSlack({}) });
  const code = office.addMember({ id: "an", name: "An", admin: true });
  const roomId = office.createRoom("an", "Thử");
  const serve = async () => {
    const server = createApp(office);
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    return { server, url: `http://127.0.0.1:${server.address().port}` };
  };
  const before = await serve(), after = await serve();
  const link = new OfficeLink({ dataDir: dir, engine: "fake" });
  try {
    office.publicUrl = "http://127.0.0.1:9";
    await link.connect(`${before.url}/#vao-${code}`, "");
    await until(async () => (await link.view()).status === "online");
    assert.equal(link.url, before.url);
    link.stop();

    office.publicUrl = after.url;
    const again = new OfficeLink({ dataDir: dir, engine: "fake" });
    again.start();
    await until(() => again.url === after.url);
    await until(async () => (await again.view()).status === "online");
    const made = await again.request(`/api/rooms/${roomId}/invites`, {});
    assert.equal(made.link, `${after.url}/#moi-${made.token}`);
    again.stop();
  } finally {
    link.stop();
    office.close();
    for (const { server } of [before, after]) { server.closeAllConnections(); server.close(); }
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(["http://127.0.0.1:8790", "http://192.168.1.10:8790", "https://office.vn"].map(reachOf), ["machine", "lan", "all"]);
});

test("người mới tìm phòng, xin vào, được duyệt thì app tự vào và có báo tin", async () => {
  const dir = mkdtempSync(join(tmpdir(), "office-xin-"));
  const office = new Office({ db: openDb(), slack: createSlack({}) });
  office.addMember({ id: "an", name: "An", admin: true });
  const server = createApp(office);
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${server.address().port}`;
  mkdirSync(join(dir, "tu"));
  writeFileSync(join(dir, "tu/office.json"), JSON.stringify({ url })); // thay cho server mặc định
  const notices = [];
  const link = new OfficeLink({ dataDir: join(dir, "tu"), engine: "fake", askMs: 30, notify: (n) => notices.push(n) });
  try {
    office.createRoom("an", "Kín");
    const roomId = office.createRoom("an", "Trang đăng nhập", [], { visibility: "lan", network: "lan" });
    const { rooms } = await link.directory();
    assert.deepEqual(rooms.map((r) => [r.name, r.by, r.near]), [["Trang đăng nhập", "An", true]]);
    await link.askIn(roomId, "Trang đăng nhập", "Phạm Văn Cường", "mình bên cấp nước");
    assert.deepEqual((await link.view()).waiting, { room: "Trang đăng nhập" });
    office.decideAsk("an", office.view("an").asks[0].id, true);
    await until(async () => (await link.view()).status === "online");
    const view = await link.view();
    assert.deepEqual([view.waiting, view.state.me.name, view.state.rooms.map((r) => r.name)], [null, "Phạm Văn Cường", ["Trang đăng nhập"]]);
    assert.ok(notices.some((n) => n.title === 'Bạn đã được vào "Trang đăng nhập"'));
  } finally {
    link.stop(); office.close(); server.closeAllConnections(); server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
