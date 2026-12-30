import { createServer } from "node:http";
import { createReadStream, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { openDb } from "./lib/db.mjs";
import { Deskby, DeskbyError } from "./lib/deskby.mjs";
import { createCoordinator } from "./lib/coordinator.mjs";
import { createAssistant, checkKey } from "./lib/assistant.mjs";
import { createGuard, defaultGateway } from "./lib/guard.mjs";
import { createSlack } from "./lib/slack.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const DATA = process.env.DESKBY_DATA || join(ROOT, "data");
const FILES = { "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/chu.js": ["chu.js", "text/javascript"], "/style.css": ["style.css", "text/css"] };
const PING_MS = 20000;
const MAX_BODY = 1024 * 1024;
const MAX_FILE_BODY = 8 * 1024 * 1024;
const MINUTE = 60000;
const LIMITS = {
  // Cả công ty có thể ra Internet bằng một địa chỉ, nên mức theo địa chỉ để rộng, mức theo người mới chặt.
  perIp: [1500, MINUTE], perMember: [300, MINUTE], stranger: [120, MINUTE],
  badKey: [15, 10 * MINUTE], badPass: [10, 10 * MINUTE], badServerPass: [10, 10 * MINUTE], register: [20, 60 * MINUTE], ask: [12, 60 * MINUTE], join: [30, 60 * MINUTE], claim: [20, 10 * MINUTE], deviceResume: [30, 10 * MINUTE],
};
/** App và máy chủ lệch số này thì không nói chuyện được với nhau, app báo bên nào cần cập nhật. */
export const API = 2;
const COOKIE_DAYS = 400; // Mức dài nhất trình duyệt cho; mỗi lần mở trang được gia hạn.
const SESSION_COOKIE = "deskby_session";
const SWEEP_MS = 6 * 36e5; // Quét phòng ngủ đông và phòng xoá mềm mỗi 6 giờ.
const STREAMS_PER_MEMBER = 12;
const STREAMS = 2000;
const KEEP_BACKUPS = 7;
// File cài app và giấy báo { build, size, notes, sha256 } của từng loại máy, đưa lên bằng tools/dua-app.mjs.
const APP_DIR = join(DATA, "app");
const APPS = {
  android: { note: "ban-moi.json", file: "deskby.apk", type: "application/vnd.android.package-archive" },
  windows: { note: "ban-moi-windows.json", file: "Deskby-Setup.exe", type: "application/vnd.microsoft.portable-executable" },
};
const KEY_FILE = join(DATA, "gemini.key");

async function readJson(req, limit = MAX_BODY) {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new DeskbyError(415, "Chỉ nhận JSON");
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > limit) throw new DeskbyError(413, "Nội dung quá lớn");
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body && typeof body === "object") return body;
  } catch { /* báo lỗi chung bên dưới */ }
  throw new DeskbyError(400, "JSON không hợp lệ");
}

function openStream(req, res, onClose) {
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
  res.write(": ok\n\n");
  res.on("close", () => { clearInterval(ping); onClose(); });
  return { send, close: () => res.end() };
}

const browserName = (ua = "") => [[/Edg\//, "Edge"], [/OPR\//, "Opera"], [/Firefox\//, "Firefox"], [/Chrome\//, "Chrome"], [/Safari\//, "Safari"]].find(([p]) => p.test(ua))?.[1]
  .concat(" trên ", [[/Android/, "Android"], [/iPhone|iPad/, "iPhone"], [/Windows/, "Windows"], [/Mac OS/, "Mac"], [/Linux/, "Linux"]].find(([p]) => p.test(ua))?.[1] ?? "máy khác") ?? "";

/** `demo`: cho chọn vai không cần mã, chỉ được bật khi máy chủ chỉ nghe trên máy này. */
export function createApp(deskby, { demo = false, connectGemini, appDir = APP_DIR, guard = createGuard({ publicUrl: deskby.publicUrl, anyHost: !!deskby.serverPassword }) } = {}) {
  const streams = new Map();
  const secure = (req) => (deskby.publicUrl ? deskby.publicUrl.startsWith("https:") : guard.client(req).https);
  const bearer = (req) => /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
  const cookieToken = (req) => {
    const raw = req.headers.cookie;
    if (!raw) return null;
    for (const part of raw.split(";")) {
      const i = part.indexOf("=");
      if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return part.slice(i + 1).trim() || null;
    }
    return null;
  };
  const sessionToken = (req) => bearer(req) ?? cookieToken(req);
  const fromWeb = (req) => req.headers["x-deskby-client"] === "web" || (!bearer(req) && !!cookieToken(req));
  /** Chưa khai địa chỉ công khai thì link theo đúng địa chỉ người đó đang mở. `hostAllowed` đã chặn tên lạ. */
  const base = (req) => deskby.publicUrl ?? `${secure(req) ? "https" : "http"}://${req.headers.host}`;
  /** Tên máy để chủ nhận ra trong danh sách thiết bị. */
  const deviceOf = (req, body) => ({ app: !fromWeb(req) && !!body.app, label: String(body.device ?? "").slice(0, 60) || browserName(req.headers["user-agent"]) });
  const setCookie = (res, token) => res.setHeader("set-cookie", `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_DAYS * 86400}${secure(res.req) ? "; Secure" : ""}`);
  const clearCookie = (res) => res.setHeader("set-cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(res.req) ? "; Secure" : ""}`);
  const routes = [
    ["POST", /^\/api\/rooms$/, (me, _, b, req) => {
      if (fromWeb(req)) throw new DeskbyError(403, "Chỉ tạo được phòng trên app Deskby");
      return { id: deskby.createRoom(me.id, b.name, b.memberIds, { visibility: b.visibility }) };
    }],
    ["POST", /^\/api\/rooms\/(\d+)\/visibility$/, (me, [id], b) => deskby.setVisibility(me.id, id, b.visibility)],
    ["POST", /^\/api\/rooms\/(\d+)\/from-join$/, (me, [id], b) => deskby.setFromJoin(me.id, id, !!b.fromJoin)],
    ["POST", /^\/api\/rooms\/(\d+)\/join$/, (me, [id], b) => deskby.join(me.id, id, { keepName: !!b.keepName })],
    ["POST", /^\/api\/rooms\/(\d+)\/ask$/, (me, [id], b) => {
      if (!guard.allow(`xin:${me.id}`, ...LIMITS.ask)) throw new DeskbyError(429, "Bạn xin vào nhiều phòng quá, chờ một giờ nhé");
      return deskby.ask(me.id, id, { note: b.note, keepName: !!b.keepName });
    }],
    ["POST", /^\/api\/rooms\/(\d+)\/ask\/cancel$/, (me, [id]) => deskby.cancelAsk(me.id, id)],
    ["POST", /^\/api\/rooms\/(\d+)\/admin$/, (me, [id], b) => deskby.setRoomAdmin(me.id, id, String(b.memberId), !!b.admin)],
    ["POST", /^\/api\/rooms\/(\d+)\/unban$/, (me, [id], b) => deskby.unban(me.id, id, String(b.memberId))],
    ["POST", /^\/api\/rooms\/(\d+)\/mute$/, (me, [id], b) => deskby.setMuted(me.id, id, !!b.muted)],
    ["POST", /^\/api\/rooms\/(\d+)\/messages\/(\d+)\/delete$/, (me, [id, msgId]) => deskby.deleteMessage(me.id, id, msgId)],
    ["GET", /^\/api\/directory$/, (me) => ({ rooms: deskby.directory(me.id) })],
    ["POST", /^\/api\/unlock$/, (me, _, b, req, who) => serverPassword(who, () => deskby.unlock(me.id, b.password))],
    ["GET", /^\/api\/devices$/, (me, _, b, req) => ({ devices: deskby.devices(me.id, sessionToken(req)) })],
    ["POST", /^\/api\/devices\/code$/, (me, _, b, req) => {
      const made = deskby.createDeviceCode(me.id);
      return { ...made, link: `${base(req)}/#may-${made.code}` };
    }],
    ["POST", /^\/api\/devices\/remove$/, (me, _, b) => deskby.removeDevice(me.id, b.id)],
    ["POST", /^\/api\/devices\/bind$/, (me, _, b, req) => deskby.bindDeviceKey(me.id, sessionToken(req), { pubKey: b.pubKey, signature: b.signature, label: b.device })],
    ["POST", /^\/api\/devices\/requests\/(\d+)$/, (me, [id], b) => deskby.answerDevice(me.id, id, !!b.accept)],
    ["POST", /^\/api\/rooms\/(\d+)\/delete$/, (me, [id]) => deskby.deleteRoom(me.id, id)],
    ["POST", /^\/api\/asks\/(\d+)$/, (me, [id], b) => deskby.decideAsk(me.id, id, !!b.accept)],
    ["POST", /^\/api\/sessions\/end$/, (me, _, b, req) => ({ ended: deskby.endOtherSessions(me.id, sessionToken(req)) })],
    ["POST", /^\/api\/members\/([a-z0-9_]+)\/block$/, (me, [id], b) => deskby.setBlocked(me.id, id, !!b.blocked)],
    ["POST", /^\/api\/members\/([a-z0-9_]+)\/delete$/, (me, [id]) => deskby.adminDeleteMember(me.id, id)],
    ["POST", /^\/api\/members\/([a-z0-9_]+)\/reset-password$/, (me, [id]) => deskby.adminResetPassword(me.id, id)],
    ["GET", /^\/api\/rooms\/(\d+)$/, (me, [id]) => deskby.viewRoom(me.id, id)],
    ["GET", /^\/api\/rooms\/(\d+)\/search$/, (me, [id], _, req) => ({ results: deskby.searchMessages(me.id, id, new URL(req.url, "http://deskby").searchParams.get("q") ?? "") })],
    ["POST", /^\/api\/rooms\/(\d+)\/messages$/, (me, [id], b) => ({ id: deskby.post(me.id, id, b.text, b.attachments).message.id })],
    ["POST", /^\/api\/rooms\/(\d+)\/messages\/(\d+)\/pin$/, (me, [id, msgId], b) => deskby.pinMessage(me.id, id, msgId, !!b.pinned)],
    ["POST", /^\/api\/rooms\/(\d+)\/files$/, (me, [id], b) => deskby.saveAttachment(me.id, id, b)],
    ["POST", /^\/api\/rooms\/(\d+)\/members$/, (me, [id], b) => deskby.invite(me.id, id, b.memberId)],
    ["POST", /^\/api\/rooms\/(\d+)\/agent$/, (me, [id], b) => deskby.setAgentJoined(me.id, id, !!b.joined)],
    ["POST", /^\/api\/rooms\/(\d+)\/closed$/, (me, [id], b) => deskby.setClosed(me.id, id, !!b.closed)],
    ["POST", /^\/api\/rooms\/(\d+)\/invites$/, (me, [id], b, req) => {
      const tokens = deskby.createInvites(me.id, id, b.count ?? 1);
      return { links: tokens.map((token) => `${base(req)}/#moi-${token}`) };
    }],
    ["POST", /^\/api\/rooms\/(\d+)\/invites\/revoke$/, (me, [id], b) => deskby.revokeInvites(me.id, id, b.id)],
    ["POST", /^\/api\/rooms\/(\d+)\/remove$/, (me, [id], b) => deskby.removeMember(me.id, id, b.memberId ?? me.id)],
    ["POST", /^\/api\/rooms\/(\d+)\/name$/, (me, [id], b) => deskby.renameRoom(me.id, id, b.name)],
    ["POST", /^\/api\/rooms\/(\d+)\/only-called$/, (me, [id], b) => deskby.setOnlyCalled(me.id, id, !!b.onlyCalled)],
    ["POST", /^\/api\/rooms\/(\d+)\/read$/, (me, [id], b) => deskby.markRead(me.id, id, b.messageId)],
    ["POST", /^\/api\/me\/name$/, (me, _, b) => deskby.renameMe(me.id, b.name)],
    ["POST", /^\/api\/me\/password$/, (me, _, b) => deskby.setPassword(me.id, { currentPassword: b.currentPassword, newPassword: b.newPassword })],
    ["POST", /^\/api\/me\/delete$/, (me, _, b, req, who, res) => { deskby.deleteOwnWebAccount(me.id); clearCookie(res); }],
    ["POST", /^\/api\/code$/, (me) => ({ code: deskby.newCode(me.id) })],
    ["POST", /^\/api\/jobs\/(\d+)\/decide$/, (me, [id], b) => deskby.decide(me.id, id, b.action, b.text)],
    ["GET", /^\/api\/state$/, (me) => deskby.view(me.id)],
    ["POST", /^\/api\/knowledge$/, (me, _, b) => ({ masked: deskby.addKnowledge(me.id, b.name, b.text) })],
    ["POST", /^\/api\/knowledge\/remove$/, (me, _, b) => deskby.removeKnowledge(me.id, b.name)],
    ["POST", /^\/api\/gemini$/, async (me, _, b, req, who) => {
      if (!me.admin || !connectGemini) throw new DeskbyError(403, "Chỉ quản trị đặt được khoá");
      // Trang chưa có HTTPS nên không cho gửi khoá qua mạng.
      if (!who.lan || !["127.0.0.1", "::1"].includes(who.ip)) throw new DeskbyError(403, "Hãy mở Deskby trên chính máy đang chạy Deskby để đặt khoá");
      const key = String(b.key ?? "").trim();
      const problem = await checkKey(key);
      if (problem) throw new DeskbyError(400, problem);
      connectGemini(key, true);
    }],
    ["POST", /^\/api\/agent$/, (me, _, b) => deskby.updateAgent(me.id, b)],
    ["POST", /^\/api\/agent\/wake$/, (me) => deskby.wake(me.id)],
    ["POST", /^\/api\/agent\/key$/, (me) => ({ key: deskby.newStationKey(me.id) })],
    ["POST", /^\/api\/members$/, (me, _, b) => {
      if (!me.admin) throw new DeskbyError(403, "Chỉ quản trị thêm được người");
      return { code: deskby.addMember({ id: b.id, name: b.name, slackId: b.slackId, skills: b.skills }) };
    }],
  ];

  const appNote = (kind) => { try { return JSON.parse(readFileSync(join(appDir, APPS[kind].note), "utf8")); } catch { return null; } };
  function sendApp(res, kind) {
    const app = APPS[kind], file = join(appDir, app.file);
    const size = statSync(file, { throwIfNoEntry: false })?.size;
    if (!size) throw new DeskbyError(404, "Chưa có file cài");
    res.writeHead(200, { "content-type": app.type, "content-length": size, "content-disposition": `attachment; filename="${app.file}"`, "cache-control": "no-store" });
    createReadStream(file).on("error", () => res.destroy()).pipe(res);
  }

  /** Khoá sai nhiều lần từ một nơi thì ngừng trả lời nơi đó một lúc. Khoá đúng luôn qua, để người cùng mạng không bị vạ lây. */
  function check(who, found, status, message) {
    if (found) return found;
    if (!guard.allow(`sai:${who.ip}`, ...LIMITS.badKey)) {
      if (guard.allow(`ghi:${who.ip}`, 1, MINUTE)) console.warn(`Chặn tạm ${who.ip}: sai khoá nhiều lần`);
      throw new DeskbyError(429, "Sai khoá quá nhiều lần, chờ 10 phút rồi thử lại");
    }
    throw new DeskbyError(status, message);
  }
  /** Dò mật khẩu máy chủ: sai quá nhiều lần từ một nơi thì ngừng một lúc. Tạo tài khoản lần đầu chưa nhập mật khẩu thì không tính. */
  function serverPassword(who, work) {
    const key = `mkmc:${who.ip}`;
    if (guard.full(key, LIMITS.badServerPass[0])) throw new DeskbyError(429, "Sai mật khẩu máy chủ quá nhiều lần, chờ 10 phút rồi thử lại");
    try { return work(); } catch (error) {
      if (error.code === "server_password_wrong") guard.allow(key, ...LIMITS.badServerPass);
      throw error;
    }
  }
  const slow = () => new DeskbyError(429, "Bạn thao tác nhanh quá, chờ một phút nhé");

  /** Luồng sự kiện có giới hạn, và tự đóng khi phiên hoặc khoá bị thu hồi. */
  function limitedStream(req, res, owner, stillValid, onClose) {
    const open = streams.get(owner) ?? 0;
    if (open >= STREAMS_PER_MEMBER || [...streams.values()].reduce((a, b) => a + b, 0) >= STREAMS) throw new DeskbyError(429, "Đang mở quá nhiều kết nối");
    streams.set(owner, open + 1);
    const recheck = () => { if (!stillValid()) stream.close(); };
    const stream = openStream(req, res, () => {
      deskby.off("sessions", recheck);
      if (streams.get(owner) > 1) streams.set(owner, streams.get(owner) - 1);
      else streams.delete(owner);
      onClose();
    });
    deskby.on("sessions", recheck);
    return stream;
  }

  async function handle(req, res) {
    if (!guard.hostAllowed(req)) throw new DeskbyError(421, "Máy chủ này chưa nhận tên miền đang mở. Người giữ máy chủ đặt DESKBY_PASSWORD, hoặc khai tên miền ở DESKBY_URL.");
    const who = guard.client(req);
    if (!guard.allow(`ip:${who.ip}`, ...LIMITS.perIp)) throw slow();
    const { pathname, searchParams } = new URL(req.url, "http://deskby");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("x-robots-tag", "noindex, nofollow");
    res.setHeader("cross-origin-resource-policy", "same-origin");
    if (secure(req)) res.setHeader("strict-transport-security", "max-age=31536000");
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(body ?? { ok: true }));
    };

    if (req.method === "GET" && FILES[pathname]) {
      const [file, type] = FILES[pathname];
      res.writeHead(200, {
        "content-type": `${type}; charset=utf-8`, "cache-control": "no-cache", "referrer-policy": "no-referrer", "cross-origin-opener-policy": "same-origin",
        "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
        "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      return res.end(await readFile(join(ROOT, "public", file)));
    }
    // Người trong mạng công ty cài lần đầu bằng trình duyệt.
    const wanted = Object.keys(APPS).find((kind) => pathname === `/${APPS[kind].file}`);
    if (wanted && req.method === "GET") {
      if (!who.lan || !appNote(wanted)) throw new DeskbyError(404, "Không có đường dẫn này");
      if (!guard.allow(`apk:${who.ip}`, 20, 60 * MINUTE)) throw slow();
      return sendApp(res, wanted);
    }
    if (pathname === "/robots.txt") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("User-agent: *\nDisallow: /\n"); }
    // App hỏi đường này trước tiên để biết địa chỉ vừa nhập có phải máy chủ Deskby không.
    if (pathname === "/api/hello" && req.method === "GET") return json(200, { deskby: true, api: API, password: !!deskby.serverPassword, url: deskby.publicUrl });
    if (pathname === "/api/login" && req.method === "GET") return json(200, { demo: demo ? deskby.db.all("SELECT id, name FROM members ORDER BY rowid") : null });
    if (pathname === "/api/register" && req.method === "POST") {
      if (!guard.allow(`reg:${who.ip}`, ...LIMITS.register)) throw new DeskbyError(429, "Bạn tạo nhiều tài khoản quá, chờ một giờ nhé");
      const body = await readJson(req);
      const result = serverPassword(who, () => deskby.register({ name: body.name, password: body.password, serverPassword: body.serverPassword }, deviceOf(req, body)));
      setCookie(res, result.token);
      return json(200, result);
    }
    if (pathname === "/api/login" && req.method === "POST") {
      const body = await readJson(req);
      if (demo && body.demo) {
        const token = deskby.openSession(body.demo);
        return json(200, { token });
      }
      if (body.name !== undefined || body.password !== undefined) {
        const key = `${who.ip}:${String(body.name ?? "").trim().toLowerCase().slice(0, 40)}`;
        let token = null;
        try { token = deskby.loginPassword(body.name, body.password, deviceOf(req, body)); } catch (error) { if (error.status !== 401) throw error; }
        if (!token) {
          if (!guard.allow(`pass:${key}`, ...LIMITS.badPass)) throw new DeskbyError(429, "Sai mật khẩu quá nhiều lần, chờ 10 phút rồi thử lại");
          throw new DeskbyError(401, "Tên hoặc mật khẩu không đúng");
        }
        setCookie(res, token);
        return json(200, { token });
      }
      let token = null;
      try { token = deskby.login(body.code, deviceOf(req, body)); } catch (error) { if (error.status !== 401) throw error; }
      const ok = check(who, token, 401, "Mã không đúng");
      setCookie(res, ok);
      return json(200, { token: ok });
    }
    if (pathname === "/api/logout" && req.method === "POST") {
      deskby.logoutSession(sessionToken(req));
      clearCookie(res);
      return json(200, { ok: true });
    }

    if (pathname === "/api/invite" && req.method === "POST") {
      const body = await readJson(req);
      const member = deskby.memberBySession(sessionToken(req));
      let look = null;
      try { look = deskby.lookInvite(body.token, member); } catch (error) { if (error.status !== 410) throw error; }
      check(who, look, 410, "Link mời đã hết hạn hoặc bị huỷ. Xin người mời link mới nhé.");
      if (!body.join) return json(200, look);
      if (!member && !guard.allow(`vao:${who.ip}`, ...LIMITS.join)) throw slow();
      const joined = deskby.joinInvite(body.token, member, { name: body.name, keepName: !!body.keepName, ...deviceOf(req, body) });
      if (joined.token) setCookie(res, joined.token);
      return json(200, joined);
    }

    // Máy mới nhập mã của máy cũ. Mở cho cả người chưa có tài khoản ở máy này.
    if (pathname === "/api/devices/claim" && req.method === "POST") {
      if (!guard.allow(`may:${who.ip}`, ...LIMITS.claim)) throw new DeskbyError(429, "Bạn thử nhiều mã quá, chờ 10 phút nhé");
      const body = await readJson(req);
      const member = deskby.memberBySession(sessionToken(req));
      return json(200, body.confirm ? deskby.claimDevice({ code: body.code, member, keep: body.keep }, deviceOf(req, body)) : deskby.lookDeviceCode(body.code, member));
    }
    if (pathname === "/api/devices/claim/status" && req.method === "POST") {
      if (!guard.allow(`la:${who.ip}`, ...LIMITS.stranger)) throw slow();
      const { claim } = await readJson(req);
      let found = null;
      try { found = deskby.deviceStatus(claim); } catch (error) { if (error.status !== 410) throw error; }
      const ok = check(who, found, 410, "Yêu cầu này đã hết hạn");
      if (ok.token) setCookie(res, ok.token);
      return json(200, ok);
    }
    // Thiết bị cũ tự xác minh bằng cặp khoá Ed25519 khi mất phiên hoặc nhập lại địa chỉ máy chủ.
    if (pathname === "/api/devices/challenge" && req.method === "POST") {
      if (!guard.allow(`tb:${who.ip}`, ...LIMITS.deviceResume)) throw new DeskbyError(429, "Bạn kiểm tra thiết bị quá nhiều lần, chờ 10 phút nhé");
      const body = await readJson(req);
      return json(200, deskby.deviceChallenge(body.pubKey));
    }
    if (pathname === "/api/devices/resume" && req.method === "POST") {
      if (!guard.allow(`tb:${who.ip}`, ...LIMITS.deviceResume)) throw new DeskbyError(429, "Bạn kiểm tra thiết bị quá nhiều lần, chờ 10 phút nhé");
      const body = await readJson(req);
      const resumed = check(who, deskby.resumeDevice({ pubKey: body.pubKey, challenge: body.challenge, signature: body.signature }, deviceOf(req, body)), 401, "Thiết bị chưa được xác nhận");
      setCookie(res, resumed.token);
      return json(200, resumed);
    }

    if (pathname.startsWith("/station/")) {
      const m = check(who, deskby.memberByStation(bearer(req)), 401, "Khoá trạm không đúng");
      if (!guard.allow(`tram:${m.id}`, ...LIMITS.perMember)) throw slow();
      if (pathname === "/station/events" && req.method === "GET") {
        let detach;
        const key = bearer(req);
        const stream = limitedStream(req, res, `tram:${m.id}`, () => deskby.memberByStation(key), () => detach?.());
        const running = (searchParams.get("running") ?? "").split(",").filter(Boolean).map(Number);
        stream.send({ type: "hello", member: m.id, name: m.name });
        detach = deskby.attachStation(m.id, { ...stream, running, app: searchParams.get("app") === "1", engine: (searchParams.get("engine") ?? "").slice(0, 40) });
        return;
      }
      const job = /^\/station\/jobs\/(\d+)\/result$/.exec(pathname);
      if (job && req.method === "POST") {
        const { run, result } = await readJson(req);
        return json(200, { accepted: deskby.result(m.id, Number(job[1]), run, result ?? {}) });
      }
      throw new DeskbyError(404, "Không có đường dẫn này");
    }

    if (pathname.startsWith("/api/")) {
      // Phiên hết hạn là chuyện thường, không tính là dò khoá; chỉ tính khi có gửi khoá lên.
      const key = sessionToken(req);
      const me = deskby.memberBySession(key);
      if (!me) {
        if (cookieToken(req)) clearCookie(res);
        if (bearer(req)) check(who, null, 401, "Bạn cần đăng nhập lại");
        throw new DeskbyError(401, "Bạn cần đăng nhập lại");
      }
      if (!guard.allow(`nguoi:${me.id}`, ...LIMITS.perMember)) throw slow();
      if (pathname === "/api/events" && req.method === "GET") {
        const onChange = (roomId) => { if (deskby.canSee(me.id, roomId)) stream.send({ roomId }); };
        // Đọc trên điện thoại thì số chưa đọc trên máy tính cũng về 0.
        const onRead = (memberId) => { if (memberId === me.id) stream.send({ roomId: null }); };
        deskby.setPresence(me.id, 1);
        const stream = limitedStream(req, res, me.id, () => deskby.memberBySession(key), () => { deskby.off("changed", onChange); deskby.off("read", onRead); deskby.setPresence(me.id, -1); });
        deskby.on("changed", onChange);
        deskby.on("read", onRead);
        return;
      }
      const fileMatch = /^\/api\/rooms\/(\d+)\/files\/(anh_[\w-]+)$/.exec(pathname);
      if (fileMatch && req.method === "GET") {
        const { buffer, mime } = deskby.readAttachment(me.id, Number(fileMatch[1]), fileMatch[2]);
        res.writeHead(200, { "content-type": mime, "content-length": buffer.length, "cache-control": "private, max-age=86400" });
        return res.end(buffer);
      }
      // Máy của từng người lấy bản mới về rồi phát cho điện thoại và app máy tính của họ.
      const app = /^\/api\/app(\/windows)?(?:\/(\d+))?$/.exec(pathname);
      if (app && req.method === "GET") {
        const kind = app[1] ? "windows" : "android", latest = appNote(kind);
        if (!app[2]) return json(200, { latest });
        if (latest?.build !== Number(app[2])) throw new DeskbyError(404, "Không còn bản này");
        if (!guard.allow(`apk:${me.id}`, 20, 60 * MINUTE)) throw slow();
        return sendApp(res, kind);
      }
      for (const [method, pattern, run] of routes) {
        const match = method === req.method && pattern.exec(pathname);
        if (match) {
          const limit = /^\/api\/rooms\/\d+\/files$/.test(pathname) ? MAX_FILE_BODY : MAX_BODY;
          return json(200, await run(me, match.slice(1).map((x) => (/^\d+$/.test(x) ? Number(x) : x)), method === "POST" ? await readJson(req, limit) : {}, req, who, res));
        }
      }
    }
    throw new DeskbyError(404, "Không có đường dẫn này");
  }

  deskby.setMaxListeners(0);
  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!(error instanceof DeskbyError)) console.error(error);
      if (res.headersSent) return res.end();
      res.writeHead(error.status ?? 500, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: error.status ? error.message : "Deskby gặp lỗi, xem cửa sổ máy chủ", ...(error.status && error.code && { code: error.code }) }));
    });
  });
  // Hạn cho việc GỬI yêu cầu lên; luồng sự kiện gửi xong ngay nên vẫn mở lâu được. Chặn kiểu gửi nhỏ giọt để chiếm kết nối.
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;
  server.maxHeadersCount = 60;
  server.maxConnections = 5000;
  return server;
}

export function start({ dbPath = join(DATA, "deskby.db"), demo = false, env = process.env, ...options } = {}) {
  const host = demo ? "127.0.0.1" : env.DESKBY_HOST || "127.0.0.1";
  const port = Number(env.DESKBY_PORT || 8790);
  // Không bắt buộc: có mật khẩu thì tên miền nào trỏ tới cũng vào được. Khai ở đây thì chỉ nhận đúng tên đó, và app của mọi người tự chuyển sang.
  const publicUrl = env.DESKBY_URL ? new URL(env.DESKBY_URL).origin : null;
  const baseUrl = publicUrl ?? `http://127.0.0.1:${port}`;
  const deskby = new Deskby({
    db: openDb(dbPath), uploadDir: dbPath === ":memory:" ? null : join(DATA, "uploads"), slack: createSlack({ token: demo ? "" : env.SLACK_BOT_TOKEN }), baseUrl: demo ? baseUrl : publicUrl, publicUrl, serverPassword: demo ? "" : env.DESKBY_PASSWORD ?? "", backup: env.DESKBY_BACKUP ? () => backupBeforeMerge(env.DESKBY_BACKUP) : null, ...options,
  });
  // Gộp tài khoản xong không tách lại được, nên giữ một bản ngay trước đó.
  const backupBeforeMerge = (dir) => {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    deskby.db.copyTo(join(dir, `truoc-gop-${new Date().toISOString().replace(/\D/g, "").slice(0, 17)}.db`));
    for (const old of readdirSync(dir).filter((f) => /^truoc-gop-\d+\.db$/.test(f)).sort().slice(0, -KEEP_BACKUPS)) rmSync(join(dir, old));
  };
  const connectGemini = (apiKey, save = false) => {
    if (save) writeFileSync(KEY_FILE, apiKey, { mode: 0o600 });
    deskby.coordinator = createCoordinator({ apiKey });
    deskby.assistant = createAssistant({ apiKey });
    deskby.webDown = null;
    deskby.emit("changed", null);
  };
  let key = env.GEMINI_API_KEY;
  if (!key && !demo && dbPath === join(DATA, "deskby.db")) try { key = readFileSync(KEY_FILE, "utf8").trim(); } catch { /* chưa đặt khoá */ }
  if (key && !demo) connectGemini(key);
  const list = (text) => (text ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const guard = createGuard({ publicUrl, anyHost: !demo && !!env.DESKBY_PASSWORD, gateway: defaultGateway(), proxies: list(env.DESKBY_PROXY) });
  const server = createApp(deskby, { demo, connectGemini: demo ? null : connectGemini, guard });
  const sweep = () => {
    try {
      const r = deskby.sweepRooms();
      if (r.warned || r.archived || r.purged) console.log(`Dọn phòng: báo ${r.warned}, cất ${r.archived}, xoá hẳn ${r.purged}`);
    } catch (error) { console.error("Lỗi quét phòng:", error.message); }
  };
  sweep();
  const sweepTimer = setInterval(sweep, SWEEP_MS);
  sweepTimer.unref?.();
  server.once("close", () => clearInterval(sweepTimer));
  if (env.DESKBY_BACKUP) {
    const dir = env.DESKBY_BACKUP;
    const backup = () => {
      try {
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        const file = join(dir, `deskby-${new Date().toLocaleDateString("sv-SE")}.db`);
        rmSync(file, { force: true });
        deskby.db.copyTo(file);
        for (const old of readdirSync(dir).filter((f) => /^deskby-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -KEEP_BACKUPS)) rmSync(join(dir, old));
      } catch (error) { console.error("Không sao lưu được:", error.message); }
    };
    backup();
    setInterval(backup, 864e5).unref();
  }
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      console.log(`Deskby đang chạy ở ${baseUrl}`);
      console.log(`Trợ lí Gemini: ${key && !demo ? "bật" : demo ? "giả" : "tắt, dán khoá ở mục Agent của tôi"}. Slack: ${!demo && env.SLACK_BOT_TOKEN ? "bật" : "chưa nối, tin chỉ hiện trên màn hình"}.`);
      resolve({ deskby, server, baseUrl });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { deskby } = await start();
  if (!deskby.db.get("SELECT 1 FROM members")) console.log("Chưa có ai. Mở Deskby, vào Phòng rồi nhập địa chỉ này. Người vào đầu tiên là quản lý tổng.");
}
