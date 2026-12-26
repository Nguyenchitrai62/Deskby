import assert from "node:assert/strict";
import { request } from "node:http";
import test from "node:test";
import { openDb } from "../lib/db.mjs";
import { createGuard, defaultGateway } from "../lib/guard.mjs";
import { GATE_PER_DAY, Office } from "../lib/office.mjs";
import { createSlack } from "../lib/slack.mjs";
import { createApp } from "../server.mjs";

const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });

test("nhận diện mạng: sau tunnel không ai được tính là cùng mạng nội bộ chỉ vì IP nội bộ", () => {
  const g = createGuard({ gateway: "10.210.10.1", lanIps: ["203.0.113.9"] });
  assert.deepEqual(g.client(req("::ffff:10.0.9.11")), { ip: "10.0.9.11", lan: true, network: "lan" });
  // Tunnel chạy trên chính máy chủ nên kết nối mang địa chỉ cổng ra 10.210.10.1.
  assert.deepEqual(g.client(req("10.210.10.1", { "cf-connecting-ip": "198.51.100.7" })), { ip: "198.51.100.7", lan: false, network: "ip:198.51.100.7" });
  assert.equal(g.client(req("10.210.10.1", { "cf-connecting-ip": "203.0.113.9" })).network, "lan");
  assert.equal(g.client(req("10.210.10.1", { "cf-connecting-ip": "2001:db8:1:2:aaaa::1" })).network, "ip:2001:db8:1:2");
  assert.deepEqual(g.client(req("10.210.10.1")), { ip: "10.210.10.1", lan: false, network: null });
  // Tự ghi địa chỉ giả từ trong mạng: không được tin.
  assert.deepEqual(g.client(req("10.0.9.11", { "cf-connecting-ip": "1.2.3.4" })), { ip: "10.0.9.11", lan: false, network: null });
  assert.equal(g.client(req("127.0.0.1", { "x-forwarded-for": "10.0.0.5" })).lan, false);
  const h = createGuard({ gateway: "10.210.10.1", proxies: ["192.168.1.10", "172."] });
  assert.equal(h.client(req("192.168.1.10")).lan, false);
  assert.equal(h.client(req("172.20.0.9", { "cf-connecting-ip": "198.51.100.7" })).ip, "198.51.100.7");
  assert.equal(h.client(req("10.0.9.11")).lan, true);
  assert.equal(defaultGateway(() => "Iface\tDestination\tGateway\neth0\t00000000\t010AD20A\t0003\n"), "10.210.10.1");
  assert.equal(defaultGateway(() => { throw new Error("không có"); }), null);
});

function office(t) {
  const o = new Office({ db: openDb(), slack: createSlack() });
  t.after(() => o.close());
  o.addMember({ id: "an", name: "An", admin: true });
  o.addMember({ id: "binh", name: "Bình" });
  return o;
}

test("phòng ẩn, cùng mạng, công khai: thấy đúng người, và luôn phải được duyệt", (t) => {
  const o = office(t);
  o.createRoom("an", "Ẩn");
  const lan = o.createRoom("an", "Cùng mạng", [], { visibility: "lan", network: "lan" });
  const all = o.createRoom("an", "Công khai", [], { visibility: "public" });
  const names = (network, m = null) => o.directory(m, network).map((r) => r.name).sort();
  assert.deepEqual(names("lan"), ["Công khai", "Cùng mạng"]);
  assert.deepEqual(names("ip:1.2.3.4"), ["Công khai"]);
  assert.deepEqual(names(null), ["Công khai"]);
  assert.throws(() => o.ask({ roomId: 1, name: "Cường", network: "lan" }), /Không có phòng này/);
  assert.throws(() => o.ask({ roomId: lan, name: "Cường", network: "ip:1.2.3.4" }), /Không có phòng này/);
  assert.throws(() => o.ask({ roomId: all, name: "an" }), /Đã có người tên này/);

  const { token } = o.ask({ roomId: lan, name: "Phạm Văn Cường", note: "bên cấp nước", network: "lan", ip: "10.0.9.5" });
  assert.equal(o.askStatus(token).status, "wait");
  assert.equal(o.db.get("SELECT COUNT(*) AS n FROM members").n, 2); // chưa duyệt thì chưa thành thành viên
  const [a] = o.view("an").asks;
  assert.deepEqual([a.name, a.note, a.near, a.room], ["Phạm Văn Cường", "bên cấp nước", 1, "Cùng mạng"]);
  assert.equal(o.view("binh").asks.length, 0);
  assert.throws(() => o.decideAsk("binh", a.id, true), /Không có lời xin này/);
  o.decideAsk("an", a.id, true);
  const got = o.askStatus(token);
  assert.equal(o.memberBySession(got.token).name, "Phạm Văn Cường");
  assert.ok(o.canSee("pham_van_cuong", lan) && !o.canSee("pham_van_cuong", all));
  assert.throws(() => o.decideAsk("an", a.id, true), /đã được trả lời/);

  // Người đã có tài khoản xin thì khỏi mã; bị từ chối thì hôm nay không xin lại được.
  const binh = o.memberBySession(o.openSession("binh"));
  assert.deepEqual(o.ask({ roomId: all, member: binh }), {});
  assert.equal(o.directory(binh, null)[0].asked, true);
  o.decideAsk("an", o.view("an").asks[0].id, false);
  assert.throws(() => o.ask({ roomId: all, member: binh }), /chưa đồng ý/);
  o.setVisibility("an", all, "hidden");
  assert.deepEqual(names("lan"), ["Cùng mạng"]);
  assert.throws(() => o.setVisibility("binh", lan, "public"), /Không có phòng này/);
});

test("phiên: bỏ không 60 ngày thì hết hạn, đăng xuất nơi khác, chặn người thì mất hết đường vào", (t) => {
  let now = Date.now();
  const o = new Office({ db: openDb(), slack: createSlack(), now: () => now });
  t.after(() => o.close());
  o.addMember({ id: "an", name: "An", admin: true });
  const code = o.addMember({ id: "binh", name: "Bình" });
  const a = o.login(code), b = o.login(code);
  now += 59 * 864e5;
  assert.ok(o.memberBySession(a));
  now += 2 * 864e5;
  assert.ok(o.memberBySession(a));
  assert.equal(o.memberBySession(b), null);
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
  const o = new Office({ db: openDb(), slack: createSlack(), gateRetryMs: [], coordinator: { route: async () => { asked += 1; return { work: false }; } } });
  t.after(() => o.close());
  o.addMember({ id: "an", name: "An", admin: true });
  o.addMember({ id: "binh", name: "Bình" });
  const r = o.createRoom("an", "p");
  o.setAgentJoined("an", r, true);
  const { token } = o.joinInvite(o.createInvite("an", r), null, "Khách Lạ");
  const guest = o.memberBySession(token).id;
  assert.throws(() => o.createRoom(guest, "x", ["binh"]), /Không có người này/);
  o.createRoom(guest, "y", ["an"]);
  o.gateUse = { day: new Date().toLocaleDateString("sv-SE"), all: 0, members: new Map([[guest, GATE_PER_DAY.member]]) };
  await o.post(guest, r, "xem giúp").routed;
  assert.equal(asked, 0);
  assert.equal(o.view("an").inbox.length, 1);
});

test("qua HTTP: tên miền lạ bị từ chối, sai khoá nhiều thì chặn, có header bảo vệ, xin vào rồi nhận phiên", async (t) => {
  const o = office(t);
  o.publicUrl = "https://office.vi-du.vn";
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
  const from = (ip) => ({ host: "office.vi-du.vn", headers: { "cf-connecting-ip": ip } });
  assert.equal((await call("/", { host: "xau.vn" })).status, 421);
  const page = await call("/", from("198.51.100.1"));
  assert.equal(page.status, 200);
  assert.match(page.headers["strict-transport-security"], /max-age/);
  assert.match(page.headers["content-security-policy"], /default-src 'none'/);
  assert.equal(page.headers["access-control-allow-origin"], undefined);

  // Người ngoài chỉ thấy phòng công khai; xin, được duyệt, rồi mới có phiên.
  o.createRoom("an", "Nội bộ", [], { visibility: "lan", network: "lan" });
  const open = o.createRoom("an", "Mở", [], { visibility: "public" });
  assert.deepEqual((await call("/api/directory", from("198.51.100.1"))).body.rooms.map((r) => r.name), ["Mở"]);
  assert.equal((await call("/api/directory")).body.rooms.length, 2);
  const asked = await call("/api/ask", { ...from("198.51.100.1"), body: { roomId: open, name: "Người Ngoài" } });
  o.decideAsk("an", o.view("an").asks[0].id, true);
  const { body } = await call("/api/ask/status", { ...from("198.51.100.1"), body: { token: asked.body.token } });
  const mine = (path, extra = {}) => call(path, { ...from("198.51.100.1"), ...extra, headers: { "cf-connecting-ip": "198.51.100.1", authorization: `Bearer ${body.token}` } });
  assert.deepEqual((await mine("/api/state")).body.rooms.map((r) => r.name), ["Mở"]);
  assert.equal((await mine("/api/members/an/block", { body: { blocked: true } })).status, 403);
  assert.equal((await mine("/api/gemini", { body: { key: "x" } })).status, 403);

  // Dò khoá: sau 15 lần thì nơi đó bị ngừng, nơi khác vẫn vào được.
  for (let i = 0; i < 15; i++) assert.equal((await call("/api/login", { ...from("203.0.113.5"), body: { code: `nguoi_${i}` } })).status, 401);
  assert.equal((await call("/api/login", { ...from("203.0.113.5"), body: { code: "nguoi_x" } })).status, 429);
  assert.equal((await call("/api/login", { ...from("203.0.113.6"), body: { code: "nguoi_x" } })).status, 401);
  for (let i = 0; i < 6; i++) await call("/api/ask", { ...from("203.0.113.7"), body: { roomId: open, name: `Ai Đó ${i}` } });
  assert.equal((await call("/api/ask", { ...from("203.0.113.7"), body: { roomId: open, name: "Ai Nữa" } })).status, 429);
});
