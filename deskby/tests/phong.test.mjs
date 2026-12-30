// Luật phòng: tài khoản theo thiết bị, ba kiểu phòng, link mời một lần, admin, gộp tài khoản.
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../lib/db.mjs";
import { cleanName, labels } from "../lib/names.mjs";
import { MAX_DEVICES, Deskby } from "../lib/deskby.mjs";
import { createApp } from "../server.mjs";

const slack = { send: async () => "simulated" };
function setup(options = {}) {
  let now = Date.parse("2026-12-28T08:00:00+07:00");
  const o = new Deskby({ db: openDb(), slack, now: () => now, ...options });
  const join = (name, extra = {}, device = { app: true }) => o.memberBySession(o.register({ name, serverPassword: options.serverPassword, ...extra }, device).token).id;
  return { o, join, later: (ms) => { now += ms; }, at: () => now };
}
const code = (fn) => { try { fn(); } catch (error) { return error.code ?? error.status; } return null; };
const text = (o, who, room) => o.viewRoom(who, room).messages.map((m) => m.text);

test("tên chỉ để hiện: trùng được, giống hệt mới kèm mã", () => {
  assert.equal(cleanName("  Na\u200Bm \u00A0 Kế\ttoán "), "Nam Kế toán");
  assert.equal(cleanName("Ho\u00E0"), cleanName("Hoa\u0300"));
  const shown = labels([{ id: 1, name: "Nam", tag: "a3f2" }, { id: 2, name: "Nam", tag: "7c1e" }, { id: 3, name: "nam", tag: "0000" }, { id: 4, name: "Nám", tag: "1111" }]);
  assert.deepEqual([...shown.values()], ["Nam #a3f2", "Nam #7c1e", "nam", "Nám"]);
});

test("mật khẩu máy chủ chỉ hỏi khi tạo tài khoản, để trống thì khỏi hỏi", () => {
  const { o } = setup({ serverPassword: "mo-cua" });
  assert.equal(code(() => o.register({ name: "An" })), "server_password");
  assert.equal(code(() => o.register({ name: "An", serverPassword: "sai" })), "server_password_wrong");
  const { token } = o.register({ name: "An", serverPassword: "mo-cua" });
  assert.equal(o.memberBySession(token).admin, 1, "người đầu tiên là quản lý tổng");
  assert.equal(o.memberBySession(o.register({ name: "Bình", serverPassword: "mo-cua" }).token).admin, 0);
  assert.ok(setup().o.register({ name: "An" }).token);
});

test("thiết bị không hết hạn, gỡ được từng máy, tối đa năm máy", () => {
  const { o, join, later } = setup();
  const an = join("An", {}, { app: true, label: "PC công ty" });
  const web = o.openSession(an, { label: "Chrome" });
  later(400 * 864e5);
  assert.equal(o.memberBySession(web).id, an);
  assert.deepEqual(o.devices(an, web).map((d) => [d.label, d.app, d.current]).sort(), [["Chrome", false, true], ["PC công ty", true, false]]);
  for (let i = 2; i < MAX_DEVICES; i++) o.openSession(an, { app: true });
  o.openSession(an, { app: true, label: "Máy thứ sáu" }); // chỗ của trình duyệt bỏ không
  assert.equal(o.memberBySession(web), null);
  assert.throws(() => o.openSession(an, { app: true }), /gỡ bớt/);
  o.removeDevice(an, o.devices(an)[0].id);
  assert.equal(o.devices(an).length, MAX_DEVICES - 1);
});

test("ba kiểu phòng: mở thì vào luôn, cần duyệt thì chờ, ẩn thì không ai thấy", () => {
  const { o, join } = setup();
  const an = join("An"), binh = join("Bình");
  const open = o.createRoom(an, "Chung", [], { visibility: "open" }), ask = o.createRoom(an, "Nhóm"), hidden = o.createRoom(an, "Riêng", [], { visibility: "hidden" });
  assert.deepEqual(o.directory(binh).map((r) => [r.name, r.kind]), [["Chung", "open"], ["Nhóm", "ask"]]);
  assert.throws(() => o.join(binh, ask), /phải xin/);
  assert.throws(() => o.join(binh, hidden), /Không có phòng này/);
  assert.throws(() => o.ask(binh, hidden), /Không có phòng này/);
  o.join(binh, open);
  assert.ok(o.canSee(binh, open));
  o.ask(binh, ask, { note: "bên cấp nước" });
  o.ask(binh, ask);
  const [card, ...rest] = o.view(an).asks;
  assert.equal(rest.length, 0);
  assert.match(card.name, /^Bình #[0-9a-f]{4}$/, "người duyệt luôn thấy mã");
  assert.equal(o.directory(binh)[0].asked, true);
  o.decideAsk(an, card.id, true);
  assert.ok(o.canSee(binh, ask));
  assert.throws(() => o.setVisibility(binh, ask, "open"), /Chỉ admin phòng/);
});

test("vào phòng thì agent tắt, bật rồi thì thôi nhắc", () => {
  const { o, join } = setup({ assistant: { answer: async () => ({ kind: "answer", text: "ok" }) } });
  const an = join("An"), binh = join("Bình");
  const r = o.createRoom(an, "Chung", [], { visibility: "open" });
  o.join(binh, r);
  assert.deepEqual([o.viewRoom(binh, r).agentJoined, o.viewRoom(binh, r).agentHint], [false, true]);
  o.setAgentJoined(binh, r, true);
  o.setAgentJoined(binh, r, false);
  assert.deepEqual([o.viewRoom(binh, r).agentJoined, o.viewRoom(binh, r).agentHint], [false, false]);
});

test("trùng tên lúc vào phòng thì nhắc, giữ tên thì hiện mã", () => {
  const { o, join } = setup();
  const an = join("Nam"), other = join("Nam"), lower = join("nam");
  const r = o.createRoom(an, "Chung", [], { visibility: "open" });
  assert.equal(code(() => o.join(other, r)), "same_name");
  o.join(lower, r);
  assert.deepEqual(o.viewRoom(an, r).members.map((m) => m.name).sort(), ["Nam", "nam"]);
  o.join(other, r, { keepName: true });
  assert.equal(o.viewRoom(an, r).members.filter((m) => /^Nam #/.test(m.name)).length, 2);
  assert.match(text(o, an, r).at(-1), /^Nam #[0-9a-f]{4} đã vào phòng\.$/);
  o.renameMe(other, "Nam Kế toán");
  assert.match(text(o, an, r).at(-1), /^Nam đổi tên thành Nam Kế toán\.$/);
  assert.deepEqual(o.viewRoom(an, r).members.map((m) => m.name).sort(), ["Nam", "Nam Kế toán", "nam"]);
});

test("link mời: chỉ phòng ẩn, mỗi link một người, xem trước không mất lượt", () => {
  const { o, join, later } = setup({ serverPassword: "x" });
  const an = join("An"), binh = join("Bình");
  const shown = o.createRoom(an, "Nhóm"), r = o.createRoom(an, "Riêng", [], { visibility: "hidden" });
  assert.throws(() => o.createInvites(an, shown), /không cần link mời/);
  const [one, two, three] = o.createInvites(an, r, 3);
  assert.equal(new Set([one, two, three]).size, 3);
  o.lookInvite(one); o.lookInvite(one);
  const guest = o.memberBySession(o.joinInvite(one, null, { name: "Khách" }).token);
  assert.throws(() => o.joinInvite(one, null, { name: "Người khác" }), /đã có người dùng/);
  assert.equal(o.joinInvite(one, guest).roomId, r, "chính người đó mở lại thì vẫn vào được");
  // Không hỏi mật khẩu máy chủ, nên chỉ thấy phòng được mời cho tới khi nhập mật khẩu.
  assert.equal(o.view(guest.id).me.locked, true);
  assert.deepEqual(o.directory(guest.id), []);
  assert.throws(() => o.ask(guest.id, shown), /Không có phòng này/);
  o.unlock(guest.id, "x");
  assert.equal(o.directory(guest.id).length, 1);
  o.joinInvite(two, o.memberBySession(o.openSession(binh)));
  const { invites } = o.viewRoom(an, r);
  assert.equal(invites.filter((i) => i.usedAt).length, 2);
  assert.ok(!JSON.stringify(invites).includes(three));
  assert.equal(o.viewRoom(binh, r).invites, undefined);
  o.revokeInvites(an, r, invites.find((i) => !i.usedAt).id);
  assert.throws(() => o.lookInvite(three), /hết hạn hoặc bị huỷ/);
  const [late] = o.createInvites(an, r);
  later(8 * 864e5);
  assert.throws(() => o.lookInvite(late), /hết hạn/);
});

test("mời ra là chặn, kể cả bằng link; bỏ chặn mới vào lại được", () => {
  const { o, join } = setup();
  const an = join("An"), binh = join("Bình");
  const r = o.createRoom(an, "Riêng", [], { visibility: "hidden" });
  const [first, second] = o.createInvites(an, r, 2);
  const session = () => o.memberBySession(o.openSession(binh));
  o.joinInvite(first, session());
  o.removeMember(an, r, binh);
  assert.throws(() => o.joinInvite(first, session()), /đã có người dùng/);
  assert.throws(() => o.joinInvite(second, session()), /mời bạn ra/);
  assert.equal(o.viewRoom(an, r).invites.filter((i) => !i.usedAt).length, 1, "bị chặn thì không mất link");
  o.setVisibility(an, r, "open");
  assert.throws(() => o.join(binh, r), /mời bạn ra/);
  assert.equal(o.viewRoom(an, r).bans[0].id, binh);
  o.unban(an, r, binh);
  o.join(binh, r);
  o.removeMember(binh, r, binh);
  o.join(binh, r); // tự rời thì vào lại được
});

test("nhiều admin: ai cũng duyệt được, người giữ phòng rời thì giao lại", () => {
  const { o, join } = setup();
  const [an, binh, chi, dung] = ["An", "Bình", "Chi", "Dũng"].map((n) => join(n));
  const r = o.createRoom(an, "Chung", [], { visibility: "open" });
  for (const id of [binh, chi]) o.join(id, r);
  assert.throws(() => o.removeMember(an, r, an), /admin duy nhất/);
  o.setRoomAdmin(an, r, binh, true);
  o.setVisibility(binh, r, "ask");
  o.ask(dung, r);
  o.decideAsk(binh, o.view(binh).asks[0].id, true);
  assert.throws(() => o.removeMember(binh, r, an), /người giữ phòng/);
  o.setRoomAdmin(binh, r, chi, true);
  assert.throws(() => o.setRoomAdmin(chi, r, binh, false), /Chỉ An/);
  assert.throws(() => o.removeMember(chi, r, binh), /Chỉ An/);
  o.removeMember(an, r, an);
  assert.equal(o.viewRoom(binh, r).createdBy, binh);
});

test("người mới đọc được tin cũ, trừ khi phòng chỉ cho thấy tin từ lúc vào", () => {
  const { o, join } = setup();
  const an = join("An"), binh = join("Bình"), chi = join("Chi");
  const r = o.createRoom(an, "Chung", [], { visibility: "open" });
  o.post(an, r, "bí mật cũ");
  o.pinMessage(an, r, o.viewRoom(an, r).messages.find((m) => m.text === "bí mật cũ").id);
  o.join(binh, r);
  assert.ok(text(o, binh, r).includes("bí mật cũ"));
  o.setFromJoin(an, r, true);
  o.join(chi, r);
  o.post(an, r, "tin mới");
  assert.ok(!text(o, chi, r).includes("bí mật cũ") && text(o, chi, r).includes("tin mới"));
  assert.deepEqual([o.viewRoom(chi, r).pinned.length, o.searchMessages(chi, r, "bí mật").length, o.view(chi).rooms[0].unread], [0, 0, 1]);
  assert.ok(text(o, an, r).includes("bí mật cũ"), "người giữ phòng luôn thấy đủ");
});

test("xoá tin: người gửi xoá của mình, admin xoá mọi tin, nội dung mất thật", () => {
  const { o, join } = setup();
  const an = join("An"), binh = join("Bình"), chi = join("Chi");
  const r = o.createRoom(an, "Chung", [], { visibility: "open" });
  for (const id of [binh, chi]) o.join(id, r);
  const png = Buffer.from("89504e470d0a1a0a00", "hex").toString("base64");
  const file = o.saveAttachment(binh, r, { data: png });
  const { id } = o.post(binh, r, "mật khẩu là 123", [file]).message;
  const copy = o.post(chi, r, "gửi lại", [file]).message.id;
  assert.throws(() => o.deleteMessage(chi, r, id), /Chỉ người gửi/);
  o.deleteMessage(chi, r, copy);
  assert.ok(o.readAttachment(binh, r, file.id), "ảnh còn tin khác dùng thì giữ");
  o.deleteMessage(binh, r, id);
  assert.throws(() => o.readAttachment(binh, r, file.id), /Không có file/);
  const gone = o.viewRoom(chi, r).messages.find((m) => m.id === id);
  assert.deepEqual([gone.deleted, gone.text, gone.attachments], [true, "", []]);
  assert.equal(o.searchMessages(chi, r, "123").length, 0);
  assert.ok(!JSON.stringify(o.db.all("SELECT text FROM messages")).includes("123"));
  o.deleteMessage(an, r, o.post(chi, r, "nói bậy").message.id);
});

test("phòng im lặng lâu thì cất đi chứ không xoá, mở lại là dùng tiếp", () => {
  const { o, join, later } = setup();
  const an = join("An");
  const r = o.createRoom(an, "Chung");
  o.post(an, r, "xin chào");
  later(31 * 864e5);
  assert.equal(o.sweepRooms().warned, 1);
  later(8 * 864e5);
  assert.deepEqual(o.sweepRooms(), { purged: 0, warned: 0, archived: 1 });
  later(60 * 864e5);
  assert.deepEqual(o.sweepRooms(), { purged: 0, warned: 0, archived: 0 });
  assert.ok(text(o, an, r).includes("xin chào"));
  o.setClosed(an, r, false);
  assert.equal(o.sweepRooms().warned, 0, "vừa mở lại thì chưa báo tiếp");
});

test("thêm thiết bị: máy trắng nhập mã, máy cũ đồng ý mới vào", () => {
  const { o, join, later } = setup();
  const an = join("An");
  const { code: k } = o.createDeviceCode(an);
  assert.match(k, /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  assert.deepEqual(o.lookDeviceCode(k.toLowerCase().replace("-", " ")), { name: "An", tag: o.view(an).me.tag, rooms: 0, merge: false, mine: null });
  const { claim } = o.claimDevice({ code: k }, { app: true, label: "Laptop" });
  assert.throws(() => o.claimDevice({ code: k }), /không đúng hoặc đã hết hạn/, "mã dùng một lần");
  assert.deepEqual(o.deviceStatus(claim), { status: "wait" });
  const [request] = o.view(an).links;
  assert.deepEqual([request.label, request.merge], ["Laptop", null]);
  assert.throws(() => o.answerDevice(join("Kẻ lạ"), request.id, true), /hết hạn/);
  o.answerDevice(an, request.id, true);
  const { token } = o.deviceStatus(claim);
  assert.equal(o.memberBySession(token).id, an);
  assert.throws(() => o.deviceStatus(claim), /hết hạn/);
  const refused = o.claimDevice({ code: o.createDeviceCode(an).code });
  o.answerDevice(an, o.view(an).links[0].id, false);
  assert.deepEqual(o.deviceStatus(refused.claim), { status: "no" });
  const { code: old } = o.createDeviceCode(an);
  later(11 * 60000);
  assert.throws(() => o.lookDeviceCode(old), /hết hạn/);
});

/** Hai máy, hai tài khoản: máy của `other` nhập mã của `owner`, rồi `owner` đồng ý. */
function merge(o, owner, other, keep) {
  const { code: k } = o.createDeviceCode(owner);
  const look = o.lookDeviceCode(k, o.memberBySession(o.openSession(other, { app: true })));
  const { claim } = o.claimDevice({ code: k, member: { id: other }, keep }, { app: true });
  o.answerDevice(owner, o.view(owner).links[0].id, true);
  return { look, status: o.deviceStatus(claim) };
}

test("gộp hai tài khoản đều có phòng: dồn phòng, quyền admin và tin cũ về một tên", () => {
  let backups = 0;
  const { o, join } = setup({ backup: () => { backups += 1; } });
  const trai = join("Trai"), nam = join("Nam"), khach = join("Khách");
  const both = o.createRoom(trai, "Cả hai", [], { visibility: "open" }), mine = o.createRoom(nam, "Của Nam", [], { visibility: "open" });
  o.join(nam, both); o.join(khach, mine); o.join(khach, both);
  o.post(nam, mine, "tin cũ của Nam");
  const phone = o.openSession(nam, { app: true, label: "Điện thoại" });
  const { look, status } = merge(o, trai, nam, "theirs");
  assert.deepEqual([look.merge, look.name, look.mine.name], [true, "Trai", "Nam"]);
  assert.deepEqual(status, { status: "yes", merged: true });
  assert.equal(backups, 1);
  assert.equal(o.memberBySession(phone).id, trai, "khoá cũ của máy kia dùng tiếp được");
  assert.deepEqual(o.view(trai).rooms.map((r) => r.name).sort(), ["Cả hai", "Của Nam"]);
  assert.equal(o.viewRoom(trai, mine).admin, true);
  assert.equal(o.viewRoom(trai, mine).messages.find((m) => m.text === "tin cũ của Nam").name, "Trai");
  assert.equal(o.viewRoom(khach, both).members.length, 2);
  for (const r of [both, mine]) assert.match(text(o, khach, r).at(-1), /^Trai và Nam giờ là một người, dùng tên Trai\.$/);
  assert.equal(o.db.get("SELECT 1 FROM members WHERE id = ?", nam), undefined);
});

test("gộp mà một bên chưa ở phòng nào thì ăn theo bên kia, không báo gì", () => {
  for (const flip of [false, true]) {
    const { o, join } = setup({ backup: () => assert.fail("không cần sao lưu") });
    const empty = join("Tên Trống"), full = join("Trai");
    const r = o.createRoom(full, "Chung");
    const before = text(o, full, r).length;
    const { look } = flip ? merge(o, empty, full, "theirs") : merge(o, full, empty, "mine");
    assert.equal(look.merge, false);
    assert.deepEqual([o.view(full).me.name, o.devices(full).length, text(o, full, r).length], ["Trai", 3, before]);
    assert.equal(o.db.get("SELECT 1 FROM members WHERE id = ?", empty), undefined);
  }
});

test("gộp không lách được: bị mời ra thì vẫn ở ngoài, bị chặn thì không gộp, quá năm máy thì thôi", () => {
  const { o, join } = setup();
  const boss = join("Quản lý"), a = join("A"), b = join("B");
  const r = o.createRoom(boss, "Chung", [], { visibility: "open" });
  o.createRoom(a, "Của A"); o.createRoom(b, "Của B");
  o.join(a, r); o.join(b, r);
  o.removeMember(boss, r, b);
  merge(o, a, b, "theirs");
  assert.equal(o.canSee(a, r), false);
  const c = join("C"), d = join("D");
  const { code: k } = o.createDeviceCode(c);
  o.claimDevice({ code: k, member: { id: d } });
  o.setBlocked(boss, d, true);
  assert.throws(() => o.answerDevice(c, o.view(c).links[0].id, true), /không còn dùng được/);
  const e = join("E"), f = join("F");
  for (let i = 0; i < 3; i++) { o.openSession(e, { app: true }); o.openSession(f, { app: true }); }
  o.claimDevice({ code: o.createDeviceCode(e).code, member: { id: f } });
  assert.throws(() => o.answerDevice(e, o.view(e).links[0].id, true), /Gỡ bớt/);
  assert.ok(o.db.get("SELECT 1 FROM members WHERE id = ?", f));
});

test("phòng mở: agent chỉ trả lời, không sửa mã", async () => {
  const { o, join } = setup();
  const an = join("An"), binh = join("Bình");
  const r = o.createRoom(an, "Chung", [], { visibility: "open" });
  o.join(binh, r);
  o.newStationKey(an);
  const jobs = [];
  o.attachStation(an, { send: (x) => jobs.push(x), close() {} });
  o.setAgentJoined(an, r, true);
  await o.post(binh, r, "sửa lỗi này giúp").routed;
  const job = jobs.find((x) => x.type === "job");
  assert.deepEqual([job.readOnly, job.build], [true, false]);
  o.result(an, job.id, job.run, { kind: "owner", situation: "Sai một dòng", suggestion: "Đổi a thành b", plan: true });
  assert.equal(o.view(an).inbox[0].plan, 0);
  assert.throws(() => o.decide(an, job.id, "build"), /không có cách sửa/);
});

test("kho cũ mở bằng bản mới: phòng thành cần duyệt, người tạo thành admin, ai cũng có mã", () => {
  const file = join(mkdtempSync(join(tmpdir(), "deskby-kho-")), "a.db");
  const old = openDb(file);
  old.run("INSERT INTO members (id, name) VALUES ('an', 'An')");
  old.run("INSERT INTO rooms (id, name, created_by, created, visibility) VALUES (1, 'Cũ', 'an', 0, 'lan'), (2, 'Kín', 'an', 0, 'hidden')");
  old.run("INSERT INTO room_members (room_id, member_id) VALUES (1, 'an')");
  old.close();
  const db = openDb(file);
  assert.deepEqual(db.all("SELECT visibility AS v FROM rooms ORDER BY id").map((x) => x.v), ["ask", "hidden"]);
  assert.equal(db.get("SELECT room_admin AS a FROM room_members").a, 1);
  assert.match(db.get("SELECT tag FROM members").tag, /^[0-9a-f]{4}$/);
  db.close();
});

test("qua HTTP: hỏi máy chủ, sai mật khẩu nhiều lần thì chặn, lỗi có mã để app hỏi lại", async (t) => {
  const { o } = setup({ serverPassword: "mo-cua" });
  const server = createApp(o).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const call = async (path, body, token) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  assert.deepEqual(await call("/api/hello"), { status: 200, deskby: true, api: 2, password: true, url: null });
  assert.equal((await call("/api/register", { name: "An" })).code, "server_password");
  const an = (await call("/api/register", { name: "An", serverPassword: "mo-cua", app: true, device: "PC" })).token;
  assert.equal((await call("/api/directory")).status, 401, "chưa có tài khoản thì không thấy tên phòng nào");
  const { id } = await call("/api/rooms", { name: "Riêng", visibility: "hidden" }, an);
  const { links } = await call(`/api/rooms/${id}/invites`, { count: 2 }, an);
  assert.equal(links.length, 2);
  const invite = /#moi-(.+)$/.exec(links[0])[1];
  assert.equal((await call("/api/invite", { token: invite, join: true, name: "An" })).code, "same_name");
  const guest = await call("/api/invite", { token: invite, join: true, name: "An", keepName: true });
  assert.ok(guest.token);
  const made = await call("/api/devices/code", {}, an);
  assert.match(made.link, /#may-/);
  assert.equal((await call("/api/devices/claim", { code: made.link })).name, "An");
  const { claim } = await call("/api/devices/claim", { code: made.code, confirm: true, app: true, device: "Laptop" });
  await call(`/api/devices/requests/${(await call("/api/state", null, an)).links[0].id}`, { accept: true }, an);
  const laptop = await call("/api/devices/claim/status", { claim });
  assert.equal((await call("/api/state", null, laptop.token)).me.name, "An");
  assert.deepEqual((await call("/api/devices", null, laptop.token)).devices.map((d) => d.label).sort(), ["Laptop", "PC"]);
  for (let i = 0; i < 10; i++) assert.equal((await call("/api/register", { name: "B", serverPassword: "x" })).status, 403);
  assert.equal((await call("/api/register", { name: "B", serverPassword: "mo-cua" })).status, 429);
});

test("mất hết thiết bị: người giữ máy chủ cấp mã, máy mới vào luôn, giữ quyền và phòng", () => {
  const { o, join } = setup();
  const an = join("An");
  for (let i = 1; i < MAX_DEVICES; i += 1) o.openSession(an);
  const room = o.createRoom(an, "Dự án");
  const { code: k } = o.createDeviceCode(an, { approved: true });
  const { claim } = o.claimDevice({ code: k });
  const { token } = o.deviceStatus(claim);
  assert.equal(o.memberBySession(token).id, an);
  assert.equal(o.memberBySession(token).admin, 1);
  assert.equal(o.devices(an).length, MAX_DEVICES);
  assert.ok(o.viewRoom(an, typeof room === "object" ? room.id : room));
  assert.equal(code(() => o.claimDevice({ code: k })), 410, "mã dùng một lần");
});

test("khoá thiết bị Ed25519: rớt phiên hay rời máy chủ quay lại vẫn tự nhận đúng tài khoản, gỡ thiết bị là khoá hết đường vào", () => {
  const { o } = setup();
  const makeKey = () => {
    const pair = generateKeyPairSync("ed25519");
    const pubKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64url");
    return { pubKey, sign: (msg) => sign(null, Buffer.from(msg, "utf8"), pair.privateKey).toString("base64url") };
  };
  const key = makeKey();
  const reg = o.register({ name: "An" }, { app: true, label: "PC công ty" });
  const an = o.memberBySession(reg.token).id;
  const roomId = o.createRoom(an, "Dự án A");
  o.bindDeviceKey(an, reg.token, { pubKey: key.pubKey, signature: key.sign(`deskby-bind:${an}:${key.pubKey}`), label: "PC công ty" });

  // Rời máy chủ (đăng xuất phiên cũ) rồi quay lại: tự nhận ra thiết bị, không tạo tài khoản mới và không tốn thêm suất thiết bị.
  o.logoutSession(reg.token);
  assert.equal(o.memberBySession(reg.token), null);
  const c1 = o.deviceChallenge(key.pubKey);
  assert.equal(c1.known, true);
  const resumed = o.resumeDevice({ pubKey: key.pubKey, challenge: c1.challenge, signature: key.sign(`deskby-resume:${c1.challenge}`) }, { app: true, label: "PC công ty" });
  assert.equal(resumed.memberId, an);
  assert.equal(resumed.rooms, 1);
  assert.ok(o.viewRoom(an, roomId));
  assert.equal(o.devices(an).length, 1, "thay chỗ phiên cũ, không nhân bản thiết bị");
  // Chuỗi thử chỉ dùng một lần.
  assert.equal(o.resumeDevice({ pubKey: key.pubKey, challenge: c1.challenge, signature: key.sign(`deskby-resume:${c1.challenge}`) }), null);

  // Thêm thiết bị thứ hai, sau đó gỡ thiết bị đầu từ máy thứ hai: máy đầu không tự vào lại được nữa.
  const second = o.openSession(an, { app: true, label: "Laptop" });
  const pc = o.devices(an, second).find((d) => !d.current);
  o.removeDevice(an, pc.id);
  assert.deepEqual(o.deviceChallenge(key.pubKey), { known: false });

  // Thiết bị lạ hoàn toàn không được nhận.
  assert.deepEqual(o.deviceChallenge(makeKey().pubKey), { known: false });
});
