import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DeskbyLink } from "../../plugins/deskby/server/link.ts";
import { openDb } from "../lib/db.mjs";
import { createGuard, defaultGateway } from "../lib/guard.mjs";
import { GATE_PER_DAY, Deskby } from "../lib/deskby.mjs";
import { createSlack } from "../lib/slack.mjs";
import { createApp } from "../server.mjs";

const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });

test("nhận diện mạng: sau tunnel không ai được tính là cùng mạng nội bộ chỉ vì IP nội bộ", () => {
  const g = createGuard({ gateway: "10.210.10.1" });
  assert.deepEqual(g.client(req("::ffff:10.0.9.11")), { ip: "10.0.9.11", lan: true, https: false });
  // Tunnel chạy trên chính máy chủ nên kết nối mang địa chỉ cổng ra 10.210.10.1.
  assert.deepEqual(g.client(req("10.210.10.1", { "cf-connecting-ip": "198.51.100.7" })), { ip: "198.51.100.7", lan: false, https: false });
  assert.deepEqual(g.client(req("10.210.10.1")), { ip: "10.210.10.1", lan: false, https: false });
  // Tự ghi địa chỉ giả từ trong mạng: không được tin.
  assert.deepEqual(g.client(req("10.0.9.11", { "cf-connecting-ip": "1.2.3.4" })), { ip: "10.0.9.11", lan: false, https: false });
  assert.equal(g.client(req("127.0.0.1", { "x-forwarded-for": "10.0.0.5" })).lan, false);
  const h = createGuard({ gateway: "10.210.10.1", proxies: ["192.168.1.10", "172."] });
  assert.equal(h.client(req("192.168.1.10")).lan, false);
  assert.equal(h.client(req("172.20.0.9", { "cf-connecting-ip": "198.51.100.7" })).ip, "198.51.100.7");
  assert.equal(h.client(req("10.0.9.11")).lan, true);
  assert.equal(defaultGateway(() => "Iface\tDestination\tGateway\neth0\t00000000\t010AD20A\t0003\n"), "10.210.10.1");
  assert.equal(defaultGateway(() => { throw new Error("không có"); }), null);
});

function deskby(t) {
  const o = new Deskby({ db: openDb(), slack: createSlack() });
  t.after(() => o.close());
  o.addMember({ id: "an", name: "An", admin: true });
  o.addMember({ id: "binh", name: "Bình" });
  return o;
}

test("xin vào phòng: chỉ admin phòng đó thấy và duyệt; bị từ chối thì hôm nay không xin lại được", (t) => {
  const o = deskby(t);
  o.addMember({ id: "cuong", name: "Cường" });
  const hidden = o.createRoom("an", "Ẩn", [], { visibility: "hidden" }), r = o.createRoom("an", "Nhóm");
  assert.throws(() => o.ask("cuong", hidden), /Không có phòng này/);
  o.ask("cuong", r, { note: "bên cấp nước" });
  const [a] = o.view("an").asks;
  assert.deepEqual([a.note, a.room], ["bên cấp nước", "Nhóm"]);
  assert.equal(o.view("binh").asks.length, 0);
  assert.throws(() => o.decideAsk("binh", a.id, true), /Không có lời xin này/);
  o.decideAsk("an", a.id, true);
  assert.ok(o.canSee("cuong", r) && !o.canSee("cuong", hidden));
  assert.throws(() => o.decideAsk("an", a.id, true), /đã được trả lời/);
  o.ask("binh", r);
  o.cancelAsk("binh", r);
  o.ask("binh", r);
  o.decideAsk("an", o.view("an").asks[0].id, false);
  assert.throws(() => o.ask("binh", r), /chưa đồng ý/);
  assert.throws(() => o.setVisibility("binh", r, "open"), /Không có phòng này/);
});

test("phiên: đăng xuất nơi khác, chặn người thì mất hết đường vào", (t) => {
  let now = Date.now();
  const o = new Deskby({ db: openDb(), slack: createSlack(), now: () => now });
  t.after(() => o.close());
  o.addMember({ id: "an", name: "An", admin: true });
  const code = o.addMember({ id: "binh", name: "Bình" });
  const a = o.login(code), b = o.login(code);
  now += 90 * 864e5;
  assert.ok(o.memberBySession(a) && o.memberBySession(b));
  const c = o.login(code);
  o.endOtherSessions("binh", c);
  assert.equal(o.memberBySession(a), null);
  assert.ok(o.memberBySession(c));
  assert.throws(() => o.login(code), /Mã không đúng/);
  const key = o.newStationKey("binh");
  o.setBlocked("an", "binh", true);
  assert.equal(o.memberBySession(c), null);
  assert.equal(o.memberByStation(key), null);
  assert.throws(() => o.setBlocked("binh", "an", true), /Chỉ quản trị/);
});

test("khách không kéo được người lạ vào phòng; hết mức Gemini trong ngày thì để chủ tự xem", async (t) => {
  let asked = 0;
  const o = new Deskby({ db: openDb(), slack: createSlack(), gateRetryMs: [], coordinator: { route: async () => { asked += 1; return { work: false }; } } });
  t.after(() => o.close());
  o.addMember({ id: "an", name: "An", admin: true });
  o.addMember({ id: "binh", name: "Bình" });
  const r = o.createRoom("an", "p", [], { visibility: "hidden" });
  o.setAgentJoined("an", r, true);
  const { token } = o.joinInvite(o.createInvites("an", r)[0], null, { name: "Khách Lạ" });
  const guest = o.memberBySession(token).id;
  assert.throws(() => o.createRoom(guest, "x", ["binh"]), /Không có người này/);
  o.createRoom(guest, "y", ["an"]);
  o.gateUse = { day: new Date().toLocaleDateString("sv-SE"), all: 0, members: new Map([[guest, GATE_PER_DAY.member]]) };
  await o.post(guest, r, "xem giúp").routed;
  assert.equal(asked, 0);
  assert.equal(o.view("an").inbox.length, 1);
});

test("qua HTTP: tên miền lạ bị từ chối, sai khoá nhiều thì chặn, có header bảo vệ, người chưa có tài khoản không thấy gì", async (t) => {
  const o = deskby(t);
  o.publicUrl = "https://deskby.vi-du.vn";
  const server = createApp(o);
  await new Promise((ok) => { server.listen(0, "127.0.0.1", ok); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address();
  const call = (path, { host = `127.0.0.1:${port}`, body, headers = {} } = {}) => new Promise((ok, fail) => {
    const r = request({ port, path, method: body ? "POST" : "GET", headers: { host, ...(body && { "content-type": "application/json" }), ...headers } }, (res) => {
      let text = "";
      res.on("data", (d) => { text += d; }).on("end", () => ok({ status: res.statusCode, headers: res.headers, body: text.startsWith("{") ? JSON.parse(text) : text }));
    });
    r.on("error", fail);
    r.end(body && JSON.stringify(body));
  });
  const from = (ip) => ({ host: "deskby.vi-du.vn", headers: { "cf-connecting-ip": ip } });
  assert.equal((await call("/", { host: "xau.vn" })).status, 421);
  const page = await call("/", from("198.51.100.1"));
  assert.equal(page.status, 200);
  assert.match(page.headers["strict-transport-security"], /max-age/);
  assert.match(page.headers["content-security-policy"], /default-src 'none'/);
  assert.equal(page.headers["access-control-allow-origin"], undefined);

  // Chưa có tài khoản thì không thấy tên phòng nào, kể cả phòng mở.
  const open = o.createRoom("an", "Mở", [], { visibility: "open" });
  o.createRoom("an", "Kín", [], { visibility: "hidden" });
  assert.equal((await call("/api/directory", from("198.51.100.1"))).status, 401);
  const { body } = await call("/api/register", { ...from("198.51.100.1"), body: { name: "Người Ngoài" } });
  const mine = (path, extra = {}) => call(path, { ...from("198.51.100.1"), ...extra, headers: { "cf-connecting-ip": "198.51.100.1", authorization: `Bearer ${body.token}` } });
  assert.deepEqual((await mine("/api/directory")).body.rooms.map((r) => r.name), ["Mở"]);
  assert.equal((await mine(`/api/rooms/${open}/join`, { body: {} })).status, 200);
  assert.deepEqual((await mine("/api/state")).body.rooms.map((r) => r.name), ["Mở"]);
  assert.equal((await mine("/api/members/an/block", { body: { blocked: true } })).status, 403);
  assert.equal((await mine("/api/gemini", { body: { key: "x" } })).status, 403);

  // Dò khoá: sau 15 lần thì nơi đó bị ngừng, nơi khác vẫn vào được.
  for (let i = 0; i < 15; i++) assert.equal((await call("/api/login", { ...from("203.0.113.5"), body: { code: `nguoi_${i}` } })).status, 401);
  assert.equal((await call("/api/login", { ...from("203.0.113.5"), body: { code: "nguoi_x" } })).status, 429);
  assert.equal((await call("/api/login", { ...from("203.0.113.6"), body: { code: "nguoi_x" } })).status, 401);
  for (let i = 0; i < 20; i++) await call("/api/register", { ...from("203.0.113.7"), body: { name: `Ai Đó ${i}` } });
  assert.equal((await call("/api/register", { ...from("203.0.113.7"), body: { name: "Ai Nữa" } })).status, 429);
  for (let i = 0; i < 20; i++) assert.equal((await call("/api/devices/claim", { ...from("203.0.113.8"), body: { code: "AAAA-AAAA" } })).status, 410);
  assert.equal((await call("/api/devices/claim", { ...from("203.0.113.8"), body: { code: "AAAA-AAAA" } })).status, 429);
});

test("web: đăng ký mật khẩu lưu hash ở server + HttpOnly cookie, chặn tạo phòng trên web, tự xoá & quản trị reset/xoá", async (t) => {
  const o = deskby(t);
  o.publicUrl = "https://deskby.vi-du.vn";
  const server = createApp(o);
  await new Promise((ok) => { server.listen(0, "127.0.0.1", ok); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address();
  const call = (path, { body, headers = {} } = {}) => new Promise((ok, fail) => {
    const r = request({ port, path, method: body === undefined ? "GET" : "POST", headers: { host: "deskby.vi-du.vn", "cf-connecting-ip": "198.51.100.20", ...(body !== undefined && { "content-type": "application/json" }), ...headers } }, (res) => {
      let text = "";
      res.on("data", (d) => { text += d; }).on("end", () => ok({ status: res.statusCode, headers: res.headers, body: text.startsWith("{") ? JSON.parse(text) : text }));
    });
    r.on("error", fail);
    if (body !== undefined) r.end(JSON.stringify(body));
    else r.end();
  });

  // Đăng ký web lần đầu -> nhận HttpOnly cookie, mật khẩu băm bằng scrypt trong DB.
  assert.equal((await call("/api/register", { body: { name: "Minh Web", password: "123" } })).status, 400);
  const reg = await call("/api/register", { body: { name: "Minh Web", password: "matkhau123" } });
  assert.equal(reg.status, 200);
  const setCookie = String(reg.headers["set-cookie"] ?? "");
  assert.match(setCookie, /deskby_session=phien_/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  const cookie = setCookie.split(";")[0];
  const savedHash = o.db.get("SELECT password_hash FROM members WHERE id = 'minh_web'").password_hash;
  assert.ok(savedHash.startsWith("scrypt$") && !savedHash.includes("matkhau123"));

  // Cookie hoạt động cho /api/state; web bị chặn tạo phòng.
  const st = await call("/api/state", { headers: { cookie } });
  assert.equal(st.status, 200);
  assert.equal(st.body.me.name, "Minh Web");
  assert.equal(st.body.me.hasPassword, true);
  assert.equal((await call("/api/rooms", { body: { name: "Phòng rác" }, headers: { cookie, "x-deskby-client": "web" } })).status, 403);

  // Đăng xuất rồi đăng nhập lại bằng tên + mật khẩu (không cần xin lại).
  assert.equal((await call("/api/logout", { body: {}, headers: { cookie } })).status, 200);
  assert.equal((await call("/api/state", { headers: { cookie } })).status, 401);
  assert.equal((await call("/api/login", { body: { name: "Minh Web", password: "sai" } })).status, 401);
  const back = await call("/api/login", { body: { name: "minh web", password: "matkhau123" } });
  assert.equal(back.status, 200);
  const cookie2 = String(back.headers["set-cookie"]).split(";")[0];

  // Đổi mật khẩu đòi đúng mật khẩu cũ.
  assert.equal((await call("/api/me/password", { body: { currentPassword: "sai", newPassword: "matkhaumoi" }, headers: { cookie: cookie2 } })).status, 401);
  assert.equal((await call("/api/me/password", { body: { currentPassword: "matkhau123", newPassword: "matkhaumoi" }, headers: { cookie: cookie2 } })).status, 200);
  assert.equal((await call("/api/login", { body: { name: "Minh Web", password: "matkhaumoi" } })).status, 200);

  // Tài khoản Desktop/Admin không tự xoá được; tài khoản web chính chủ tự xoá được.
  const adminToken = o.openSession("an");
  assert.equal((await call("/api/me/delete", { body: {}, headers: { authorization: `Bearer ${adminToken}` } })).status, 403);
  assert.equal((await call("/api/me/delete", { body: {}, headers: { cookie: cookie2 } })).status, 200);
  assert.equal(o.db.get("SELECT 1 FROM members WHERE id = 'minh_web'"), undefined);

  // Admin đặt lại mật khẩu và xoá tài khoản thành viên thường.
  o.register({ name: "Tú Web", password: "password123" });
  const reset = await call("/api/members/tu_web/reset-password", { body: {}, headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(reset.status, 200);
  assert.ok(reset.body.code.startsWith("nguoi_"));
  assert.equal((await call("/api/login", { body: { name: "Tú Web", password: "password123" } })).status, 401);
  assert.equal((await call("/api/login", { body: { code: reset.body.code } })).status, 200);
  assert.equal((await call("/api/members/tu_web/delete", { body: {}, headers: { authorization: `Bearer ${adminToken}` } })).status, 200);
  assert.equal(o.db.get("SELECT 1 FROM members WHERE id = 'tu_web'"), undefined);

  // Tài khoản web được duyệt vào phòng KHÔNG tự gắn agent Gemini chung và không bật được agent cá nhân.
  o.assistant = { answer: async () => ({ kind: "answer", text: "ok" }) };
  const pubRoom = o.createRoom("an", "Phòng Chung");
  const webUser = o.register({ name: "Lan Web", password: "password123" });
  const lanMember = o.memberBySession(webUser.token);
  o.ask(lanMember.id, pubRoom, { note: "cho vào" });
  o.decideAsk("an", o.view("an").asks[0].id, true);
  const rv = o.viewRoom("an", pubRoom);
  assert.equal(rv.members.find((m) => m.id === "lan_web").agentJoined, false);
  assert.ok(!rv.messages.some((m) => m.text.includes("Lan Web và trợ lí")));
  assert.throws(() => o.setAgentJoined("lan_web", pubRoom, true), /không có agent cá nhân/);
});

test("xoá mềm phòng 7 ngày cho chủ phòng/admin, khôi phục đặc biệt, và quét phòng ngủ đông 30 ngày", (t) => {
  let now = Date.UTC(2026, 0, 1);
  const o = new Deskby({ db: openDb(), slack: createSlack(), now: () => now });
  t.after(() => o.close());
  o.addMember({ id: "an", name: "An", admin: true });
  o.addMember({ id: "binh", name: "Bình" });
  o.addMember({ id: "cuong", name: "Cường" });

  // Admin xoá được phòng của người khác dù không ở trong phòng; người thường không xoá được.
  const roomBinh = o.createRoom("binh", "Phòng Bình");
  assert.throws(() => o.deleteRoom("cuong", roomBinh), /Chỉ người giữ phòng hoặc quản lý tổng/);
  o.deleteRoom("an", roomBinh);
  assert.equal(o.canSee("binh", roomBinh), false);
  assert.equal(o.directory("cuong").length, 0);
  assert.equal(o.deletedRooms().length, 1);

  // Chủ host khôi phục trước hạn 7 ngày -> phòng sống lại bình thường.
  now += 3 * 864e5;
  assert.equal(o.sweepRooms().purged, 0);
  o.restoreRoom(roomBinh);
  assert.equal(o.canSee("binh", roomBinh), true);
  assert.equal(o.deletedRooms().length, 0);

  // Xoá lại rồi để quá 7 ngày -> xoá vĩnh viễn khỏi DB.
  o.deleteRoom("binh", roomBinh);
  now += 7 * 864e5;
  assert.equal(o.sweepRooms().purged, 1);
  assert.equal(o.db.get("SELECT 1 FROM rooms WHERE id = ?", roomBinh), undefined);

  // Quét phòng ngủ đông: 30 ngày không có tin -> gửi cảnh báo; có người trả lời thì giữ, không ai trả lời sau 7 ngày -> cất đi, không bao giờ tự xoá.
  const keepRoom = o.createRoom("an", "Phòng Sống", ["binh"]);
  const deadRoom = o.createRoom("an", "Phòng Ngủ Đông", ["binh"]);
  now += 29 * 864e5;
  assert.deepEqual(o.sweepRooms(), { purged: 0, warned: 0, archived: 0 });
  now += 2 * 864e5; // > 30 ngày
  assert.deepEqual(o.sweepRooms(), { purged: 0, warned: 2, archived: 0 });
  assert.ok(o.viewRoom("an", deadRoom).messages.some((m) => m.role === "system" && m.text.includes("30 ngày")));

  // Có người phản hồi trong keepRoom -> giữ lại; deadRoom im lặng.
  now += 3 * 864e5;
  o.post("binh", keepRoom, "Phòng này vẫn đang dùng nhé");
  now += 5 * 864e5; // tổng 8 ngày từ lúc cảnh báo
  assert.deepEqual(o.sweepRooms(), { purged: 0, warned: 0, archived: 1 });
  assert.equal(o.canSee("an", keepRoom), true);
  assert.equal(o.viewRoom("an", deadRoom).closed, true);
  now += 100 * 864e5;
  assert.equal(o.sweepRooms().purged, 0);
  o.setClosed("an", deadRoom, false);
  assert.equal(o.viewRoom("an", deadRoom).closed, false);
});

test("trạng thái online, ghim tin nhắn, tìm kiếm lịch sử và gửi ảnh an toàn trong phòng", () => {
  const o = new Deskby({ db: openDb(":memory:") });
  o.addMember({ id: "an", name: "An" });
  o.addMember({ id: "binh", name: "Bình" });
  o.addMember({ id: "cuong", name: "Cường" });
  const roomId = o.createRoom("an", "Phòng Ảnh & Ghim", ["binh"]);

  // 1. Trạng thái online thực tế theo SSE presence.
  assert.equal(o.isOnline("an"), false);
  o.setPresence("an", 1);
  assert.equal(o.isOnline("an"), true);
  assert.equal(o.view("an").members.find((m) => m.id === "an").online, true);
  assert.equal(o.view("an").members.find((m) => m.id === "binh").online, false);
  o.setPresence("an", 1); // mở tab thứ 2
  o.setPresence("an", -1); // đóng 1 tab vẫn online
  assert.equal(o.isOnline("an"), true);
  o.setPresence("an", -1); // đóng tab cuối -> offline
  assert.equal(o.isOnline("an"), false);

  // 2. Ghim và bỏ ghim tin nhắn.
  const m1 = o.post("an", roomId, "Quy ước deploy: chạy build trước khi đẩy bản mới").message.id;
  o.post("binh", roomId, "Ok đã rõ quy ước");
  assert.equal(o.viewRoom("an", roomId).pinned.length, 0);
  o.pinMessage("binh", roomId, m1, true);
  let vr = o.viewRoom("an", roomId);
  assert.equal(vr.pinned.length, 1);
  assert.equal(vr.pinned[0].id, m1);
  assert.equal(vr.messages.find((m) => m.id === m1).pinned, true);
  // Không cho ghim tin hệ thống.
  const sysMsg = vr.messages.find((m) => m.role === "system");
  assert.throws(() => o.pinMessage("an", roomId, sysMsg.id, true), /Không có tin nhắn này/);
  // Bỏ ghim.
  o.pinMessage("an", roomId, m1, false);
  assert.equal(o.viewRoom("an", roomId).pinned.length, 0);

  // 3. Tìm kiếm tin nhắn trong phòng (kể cả tin cũ, chỉ thành viên phòng mới tìm được).
  assert.equal(o.searchMessages("binh", roomId, "deploy").length, 1);
  assert.equal(o.searchMessages("binh", roomId, "quy ước").length, 2);
  assert.equal(o.searchMessages("binh", roomId, "không tồn tại").length, 0);
  assert.throws(() => o.searchMessages("cuong", roomId, "deploy"), /Không có phòng này/);

  // 4. Đính kèm ảnh (PNG hợp lệ, chặn định dạng lạ, chặn vượt dung lượng, chặn người ngoài phòng).
  const png1x1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const saved = o.saveAttachment("an", roomId, { data: png1x1, name: "bug.png" });
  assert.equal(saved.mime, "image/png");
  assert.match(saved.id, /^anh_/);

  // Gửi tin chỉ có ảnh (text rỗng vẫn hợp lệ).
  const mImg = o.post("an", roomId, "", [saved]).message.id;
  vr = o.viewRoom("binh", roomId);
  const postedImg = vr.messages.find((m) => m.id === mImg);
  assert.equal(postedImg.attachments.length, 1);
  assert.equal(postedImg.attachments[0].id, saved.id);

  // Thành viên trong phòng đọc được ảnh, người ngoài phòng bị chặn 404.
  const got = o.readAttachment("binh", roomId, saved.id);
  assert.equal(got.mime, "image/png");
  assert.ok(got.buffer.length > 10);
  assert.throws(() => o.readAttachment("cuong", roomId, saved.id), /Không có phòng này/);

  // Chặn file giả mạo (không đúng magic bytes).
  const fake = "data:image/png;base64," + Buffer.from("<script>alert(1)</script>").toString("base64");
  assert.throws(() => o.saveAttachment("an", roomId, { data: fake, name: "xss.png" }), /PNG, JPG, WEBP/);
});

test("có mật khẩu thì tên miền nào trỏ tới cũng nhận, link mời theo đúng tên đang mở; không mật khẩu thì chỉ nhận IP", async (t) => {
  const start = async (serverPassword) => {
    const o = deskby(t);
    o.serverPassword = serverPassword;
    const server = createApp(o);
    await new Promise((ok) => { server.listen(0, "127.0.0.1", ok); });
    t.after(() => { server.closeAllConnections(); server.close(); });
    return (path, headers, body) => new Promise((ok, fail) => {
      const r = request({ port: server.address().port, path, method: body ? "POST" : "GET", headers: { ...(body && { "content-type": "application/json" }), ...headers } }, (res) => {
        let text = "";
        res.on("data", (d) => { text += d; }).on("end", () => ok({ status: res.statusCode, headers: res.headers, body: text.startsWith("{") ? JSON.parse(text) : text }));
      });
      r.on("error", fail);
      r.end(body && JSON.stringify(body));
    });
  };
  const tunnel = { host: "ten-moi.vn", "cf-connecting-ip": "198.51.100.1", "x-forwarded-proto": "https" };
  assert.equal((await (await start(""))("/api/hello", tunnel)).status, 421);
  const call = await start("mo-cua");
  assert.equal((await call("/api/hello", tunnel)).status, 200);
  const made = await call("/api/register", tunnel, { name: "An Mới", serverPassword: "mo-cua" });
  assert.match(String(made.headers["set-cookie"]), /; Secure/);
  const { body } = await call("/api/devices/code", { ...tunnel, authorization: `Bearer ${made.body.token}` }, {});
  assert.match(body.link, /^https:\/\/ten-moi\.vn\/#may-/);
  const plain = await call("/api/devices/code", { host: "192.168.1.10:8790", authorization: `Bearer ${made.body.token}` }, {});
  assert.match(plain.body.link, /^http:\/\/192\.168\.1\.10:8790\/#may-/);
});

test("qua HTTP và DeskbyLink: mất kết nối hoặc rời máy chủ rồi nhập lại địa chỉ sẽ tự nhận ra thiết bị, không tạo tài khoản mới; có giới hạn dò chữ ký", async (t) => {
  const o = new Deskby({ db: openDb(), slack: createSlack(), serverPassword: "mo-cua" });
  const server = createApp(o);
  await new Promise((ok) => { server.listen(0, "127.0.0.1", ok); });
  const dataDir = mkdtempSync(join(tmpdir(), "deskby-link-"));
  const link = new DeskbyLink({ dataDir, log() {} });
  t.after(() => {
    link.stop();
    server.closeAllConnections();
    server.close();
    o.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  await link.register(baseUrl, "Trai", "mo-cua");
  const { id: roomId } = await link.request("/api/rooms", { name: "Khu A", visibility: "ask" });
  // Chờ link.listen() tự gắn khoá thiết bị lên máy chủ.
  for (let i = 0; i < 40 && !o.db.get("SELECT 1 FROM device_keys"); i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(o.db.get("SELECT 1 FROM device_keys"), "khoá thiết bị phải tự được gắn lên máy chủ");

  // Giả lập rời máy chủ (hoặc mất phiên) rồi nhập lại đúng địa chỉ máy chủ.
  await link.leaveServer();
  const found = await link.check(baseUrl);
  assert.equal(found.kind, "reconnected");
  assert.equal(found.name, "Trai");
  assert.equal(found.rooms, 1);
  const state = await link.request("/api/state");
  assert.equal(state.me.name, "Trai");
  assert.equal(state.rooms.length, 1);
  assert.equal(state.rooms[0].id, roomId);
  assert.equal(o.db.all("SELECT id FROM members").length, 1, "không tạo thêm tài khoản rác");

  // Chặn dò chữ ký trên đường chưa đăng nhập.
  const pair = generateKeyPairSync("ed25519");
  const pubKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  const call = (path, body) => new Promise((ok, fail) => {
    const r = request({ port: server.address().port, path, method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.77" } }, (res) => {
      let text = "";
      res.on("data", (d) => { text += d; }).on("end", () => ok({ status: res.statusCode, body: JSON.parse(text) }));
    });
    r.on("error", fail);
    r.end(JSON.stringify(body));
  });
  for (let i = 0; i < 15; i++) assert.equal((await call("/api/devices/resume", { pubKey, challenge: "fake", signature: sign(null, Buffer.from("x"), pair.privateKey).toString("base64url") })).status, 401);
  assert.equal((await call("/api/devices/resume", { pubKey, challenge: "fake", signature: sign(null, Buffer.from("x"), pair.privateKey).toString("base64url") })).status, 429);
});
