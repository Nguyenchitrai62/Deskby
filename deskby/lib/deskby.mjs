import { createHash, createPublicKey, randomBytes, scryptSync, timingSafeEqual, verify as verifySig } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { maskSecrets } from "../../plugins/deskby/server/mask.mjs";
import { cleanDeviceCode, cleanName, fullName, labels, newDeviceCode } from "./names.mjs";

export const MAX_DEPTH = 3;
const MAX_TEXT = 8000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENTS = 3;
const HISTORY = 20;
export const MESSAGES_PER_MINUTE = 10;
export const JOBS_PER_WINDOW = 6;
const JOB_WINDOW = 10 * 60000;
const MAX_KNOWLEDGE = 200000;
const INVITE_DAYS = 7;
const INVITES_AT_ONCE = 20;
export const MAX_DEVICES = 5;
const DEVICE_CODE_MS = 10 * 60000;
const DEVICE_CHALLENGE_MS = 2 * 60000;
const MAX_DEVICE_CHALLENGES = 2000;
const ASK_DAYS = 7;
const ASKS_PER_ROOM = 30;
const REFUSED_FOR = 24 * 36e5;
const ROOMS_PER_DAY = 20;
const MIN_PASSWORD = 6;
const MAX_PASSWORD = 128;
export const STALE_DAYS = 30;
export const STALE_GRACE_DAYS = 7;
export const PURGE_DAYS = 7;
export const GATE_PER_DAY = { member: 300, all: 3000 }; // Giữ khoá Gemini khỏi bị người lạ dùng cạn.
/** open: vào luôn; ask: admin duyệt; hidden: chỉ vào bằng link mời. */
export const VISIBILITY = ["open", "ask", "hidden"];
export const GATE_RETRY_MS = [15000, 60000];
const hash = (text) => createHash("sha256").update(text).digest("hex");
const secret = (prefix) => `${prefix}_${randomBytes(24).toString("base64url")}`;
const IMAGES = [[".png", "image/png"], [".jpg", "image/jpeg"], [".webp", "image/webp"], [".gif", "image/gif"]];
const MENTION = /@agent-([a-z0-9_]+)/gi;

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${key}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith("scrypt$")) return false;
  const [, salt, hex] = stored.split("$");
  if (!salt || !hex) return false;
  const derived = scryptSync(String(password ?? ""), salt, 64);
  const saved = Buffer.from(hex, "hex");
  return derived.length === saved.length && timingSafeEqual(derived, saved);
}

/** Kiểm tra khoá công khai Ed25519 (SPKI DER dạng base64url) do thiết bị tạo. */
function parseDeviceKey(pubKey) {
  const raw = String(pubKey ?? "").trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(raw)) throw new DeskbyError(400, "Khoá thiết bị không hợp lệ");
  try {
    const key = createPublicKey({ key: Buffer.from(raw, "base64url"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ed25519") throw new Error("not ed25519");
    return { raw, key };
  } catch {
    throw new DeskbyError(400, "Khoá thiết bị không hợp lệ");
  }
}

function verifyDeviceSig(key, message, signature) {
  const sig = String(signature ?? "").trim();
  if (!/^[A-Za-z0-9_-]{64,128}$/.test(sig)) return false;
  try { return verifySig(null, Buffer.from(message, "utf8"), key, Buffer.from(sig, "base64url")); } catch { return false; }
}

function checkPassword(password) {
  const value = String(password ?? "");
  if (value.length < MIN_PASSWORD) throw new DeskbyError(400, "Mật khẩu cần ít nhất 6 ký tự");
  if (value.length > MAX_PASSWORD) throw new DeskbyError(400, "Mật khẩu quá dài");
  return value;
}

export class DeskbyError extends Error {
  /** `code`: để app biết mà hỏi lại người dùng, vd "same_name". */
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Trạng thái một việc:
 * web (trợ lí Gemini đang làm) -> done | asking (chờ người gửi) | owner (chờ chủ) | dead (đã chuyển Slack) | dismissed
 * Quá tầm trợ lí web, hoặc Deskby chưa có khoá Gemini: queued -> running trên máy chủ agent -> như trên.
 */
function detectImage(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: "image/png", ext: ".png" };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: ".jpg" };
  if (buf.length >= 6 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return { mime: "image/gif", ext: ".gif" };
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return { mime: "image/webp", ext: ".webp" };
  return null;
}

export class Deskby extends EventEmitter {
  constructor({ db, coordinator = null, assistant = null, slack, now = Date.now, graceMs = 30000, timeoutMs = 7 * 60000, appTimeoutMs = 5 * 60000, gateRetryMs = GATE_RETRY_MS, staleDays = STALE_DAYS, staleGraceDays = STALE_GRACE_DAYS, purgeDays = PURGE_DAYS, uploadDir = null, publicUrl = null, baseUrl = "", serverPassword = "", backup = null }) {
    super();
    Object.assign(this, { db, coordinator, assistant, slack, now, graceMs, timeoutMs, appTimeoutMs, gateRetryMs, staleDays, staleGraceDays, purgeDays, uploadDir, baseUrl, publicUrl, serverPassword, backup });
    this.stations = new Map();
    this.online = new Map();
    this.memFiles = new Map();
    this.deviceChallenges = new Map();
    // Những agent là phiên đang mở trong app: nhận việc xong thì ngắt kết nối, làm xong mới nối lại.
    this.apps = new Set();
    this.timers = new Map();
    this.gateUse = { day: "", all: 0, members: new Map() };
    this.webDown = null; // { reason, until } khi khoá Gemini đang nghẽn
    // Tài khoản tạo trên web không có agent cá nhân trên máy, dọn lại nếu lỡ bật từ bản cũ.
    db.run("UPDATE room_members SET agent_joined = 0 WHERE member_id IN (SELECT id FROM members WHERE guest = 1 AND password_hash IS NOT NULL AND station_hash IS NULL)");
    // Deskby vừa mở lại: việc đang chạy có thể vẫn chạy ở trạm, chờ trạm nối lại rồi mới kết luận.
    for (const m of db.all("SELECT * FROM members")) {
      if (m.dead_until) this.#wakeAt(m.id, m.dead_until);
      if (db.get("SELECT 1 FROM jobs WHERE owner_id = ? AND status IN ('queued','running')", m.id)) this.#startGrace(m.id);
    }
    queueMicrotask(() => { if (!this.closed) for (const job of db.all("SELECT * FROM jobs WHERE status = 'web'")) this.#start(job); });
  }

  /** Theo dõi kết nối đang mở (SSE) để báo chấm xanh online theo thời gian thực. */
  setPresence(memberId, delta) {
    const prev = this.online.get(memberId) ?? 0;
    const next = Math.max(0, prev + delta);
    if (next) this.online.set(memberId, next);
    else this.online.delete(memberId);
    if ((prev > 0) !== (next > 0)) this.#changed();
  }

  isOnline(memberId) {
    return (this.online.get(memberId) ?? 0) > 0 || this.stations.has(memberId);
  }

  close() {
    this.closed = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.stations.clear();
    this.online.clear();
  }

  // ---- Người và đăng nhập ----

  addMember({ id, name, admin = false, slackId = null, skills = "" }) {
    if (!/^[a-z0-9_]{2,32}$/.test(id ?? "")) throw new DeskbyError(400, "Mã người chỉ gồm chữ thường không dấu, số và dấu _");
    if (!name?.trim()) throw new DeskbyError(400, "Thiếu tên");
    if (this.db.get("SELECT 1 FROM members WHERE id = ?", id)) throw new DeskbyError(409, "Mã người này đã có");
    const code = secret("nguoi");
    this.db.run("INSERT INTO members (id, name, tag, admin, code_hash, slack_id, skills) VALUES (?, ?, ?, ?, ?, ?, ?)", id, cleanName(name), this.db.freeTag(), admin ? 1 : 0, hash(code), slackId || null, skills);
    this.#changed();
    return code;
  }

  login(code, device) {
    const m = this.db.get("SELECT id FROM members WHERE blocked = 0 AND code_hash = ?", hash(String(code ?? "")));
    if (!m) throw new DeskbyError(401, "Mã không đúng");
    return this.openSession(m.id, device);
  }

  /** Mật khẩu máy chủ chỉ hỏi lúc tạo tài khoản; để trống là ai có địa chỉ cũng vào được. */
  #checkServerPassword(password) {
    if (!this.serverPassword) return;
    if (!password) throw new DeskbyError(403, "Máy chủ này cần mật khẩu", "server_password");
    if (!timingSafeEqual(Buffer.from(hash(String(password))), Buffer.from(hash(this.serverPassword)))) throw new DeskbyError(403, "Mật khẩu máy chủ không đúng", "server_password_wrong");
  }

  /** Tài khoản mới: chỉ cần tên. Thiết bị giữ khoá nên không phải đăng nhập lại; mật khẩu riêng là tuỳ chọn. */
  register({ name, password = "", serverPassword = "" }, device) {
    this.#checkServerPassword(serverPassword);
    const clean = this.#goodName(name);
    const pass = password ? hashPassword(checkPassword(password)) : null;
    const first = !this.db.get("SELECT 1 FROM members");
    const member = this.#newMember(clean, { password: pass });
    // Người đầu tiên trên máy chủ mới là người dựng nó.
    if (first) this.db.run("UPDATE members SET admin = 1, guest = 0 WHERE id = ?", member.id);
    const token = this.openSession(member.id, device);
    this.#changed();
    return { token, memberId: member.id };
  }

  /** Vào bằng link mời thì chỉ thấy phòng được mời; nhập đúng mật khẩu máy chủ mới thấy các phòng khác. */
  unlock(memberId, password) {
    this.#checkServerPassword(password);
    this.db.run("UPDATE members SET invited_only = 0 WHERE id = ?", memberId);
    this.#changed();
  }

  /** Đăng nhập bằng tên và mật khẩu riêng. Tên có thể trùng, nên thử mật khẩu với từng người; gõ thêm #mã cũng được. */
  loginPassword(name, password, device) {
    const [, plain, tag] = /^(.*?)\s*(?:#([0-9a-f]{4}))?$/is.exec(cleanName(name)) ?? [];
    const key = slug(plain ?? "");
    const raw = String(password ?? "");
    const m = key && this.db.all("SELECT * FROM members WHERE blocked = 0 AND password_hash IS NOT NULL")
      .filter((x) => (x.id === key || slug(x.name) === key) && (!tag || x.tag === tag.toLowerCase())).slice(0, 8)
      .find((x) => verifyPassword(raw, x.password_hash));
    if (!m) throw new DeskbyError(401, "Tên hoặc mật khẩu không đúng");
    return this.openSession(m.id, device);
  }

  /** Đặt hoặc đổi mật khẩu cho chính mình. */
  setPassword(memberId, { currentPassword = "", newPassword }) {
    const m = this.#member(memberId);
    const next = checkPassword(newPassword);
    if (m.password_hash && !verifyPassword(currentPassword, m.password_hash)) throw new DeskbyError(401, "Mật khẩu hiện tại không đúng");
    this.db.run("UPDATE members SET password_hash = ? WHERE id = ?", hashPassword(next), memberId);
    this.#changed();
  }

  logoutSession(token) {
    if (!token) return;
    this.db.run("DELETE FROM sessions WHERE hash = ?", hash(String(token)));
    this.emit("sessions");
  }

  /** Tài khoản tạo trên web tự xoá chính mình khi đang đăng nhập. */
  deleteOwnWebAccount(memberId) {
    const m = this.#member(memberId);
    if (!m.guest || m.admin) throw new DeskbyError(403, "Chỉ tài khoản tạo trên web mới tự xoá được");
    this.#deleteMember(m);
  }

  /** Quản trị xoá tài khoản của thành viên thường (khi quên mật khẩu hoặc nghỉ việc). */
  adminDeleteMember(adminId, targetId) {
    if (!this.#member(adminId).admin) throw new DeskbyError(403, "Chỉ quản trị xoá được tài khoản");
    const m = this.#member(targetId);
    if (m.admin) throw new DeskbyError(400, "Không xoá được quản trị");
    this.#deleteMember(m);
  }

  /** Quản trị đặt lại mật khẩu cho thành viên quên mật khẩu và cấp link vào lại một lần. */
  adminResetPassword(adminId, targetId) {
    if (!this.#member(adminId).admin) throw new DeskbyError(403, "Chỉ quản trị đặt lại được mật khẩu");
    const m = this.#member(targetId);
    if (m.admin && targetId !== adminId) throw new DeskbyError(400, "Không đặt lại được mật khẩu của quản trị khác");
    this.db.run("UPDATE members SET password_hash = NULL WHERE id = ?", targetId);
    this.db.run("DELETE FROM sessions WHERE member_id = ?", targetId);
    this.db.run("DELETE FROM device_keys WHERE member_id = ?", targetId);
    this.emit("sessions");
    const code = this.newCode(targetId);
    this.#changed();
    return { code };
  }

  #deleteMember(m) {
    this.db.run("DELETE FROM sessions WHERE member_id = ?", m.id);
    this.db.run("DELETE FROM device_keys WHERE member_id = ?", m.id);
    for (const { id: roomId } of this.db.all("SELECT id FROM rooms WHERE created_by = ? AND deleted_at IS NULL", m.id)) {
      if (!this.#handOver(roomId, m.id)) this.#softDeleteRoom(roomId, m.id);
    }
    for (const { room_id: roomId } of this.db.all("SELECT room_id FROM room_members WHERE member_id = ?", m.id)) {
      this.#say(roomId, "system", null, `${m.name} đã rời Deskby.`);
    }
    this.db.run("DELETE FROM room_members WHERE member_id = ?", m.id);
    this.db.run("DELETE FROM reads WHERE member_id = ?", m.id);
    this.db.run("DELETE FROM knowledge WHERE member_id = ?", m.id);
    for (const table of ["asks", "bans", "mutes", "links"]) this.db.run(`DELETE FROM ${table} WHERE member_id = ?`, m.id);
    this.db.run("UPDATE jobs SET status = 'dismissed', finished = ? WHERE (owner_id = ? OR requester_id = ?) AND status IN ('queued','asking','owner','dead','web','running')", this.now(), m.id, m.id);
    this.db.run("DELETE FROM members WHERE id = ?", m.id);
    this.stations.get(m.id)?.close?.();
    this.emit("sessions");
    this.#changed();
  }

  /** Mỗi thiết bị một khoá riêng, không hết hạn, gỡ được từng máy. */
  openSession(memberId, { label = "", app = false } = {}) {
    this.#member(memberId);
    const own = this.db.all("SELECT * FROM sessions WHERE member_id = ? ORDER BY COALESCE(seen, created)", memberId);
    if (own.length >= MAX_DEVICES) {
      // Trình duyệt hay bị xoá dữ liệu nên dễ để lại phiên bỏ không; app thì để chủ tự gỡ.
      const idle = own.find((s) => !s.app);
      if (!idle) throw new DeskbyError(409, `Tài khoản này đã có ${MAX_DEVICES} thiết bị, hãy gỡ bớt một máy trước`);
      this.db.run("DELETE FROM sessions WHERE hash = ?", idle.hash);
      this.emit("sessions");
    }
    const token = secret("phien");
    this.db.run("INSERT INTO sessions (hash, member_id, created, seen, pub, label, app) VALUES (?, ?, ?, ?, ?, ?, ?)", hash(token), memberId, this.now(), this.now(),
      randomBytes(6).toString("hex"), cleanName(label) || (app ? "App Deskby" : "Trình duyệt"), app ? 1 : 0);
    return token;
  }

  memberBySession(token) {
    const row = token && this.db.get("SELECT s.*, m.blocked FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.hash = ?", hash(token));
    if (!row || row.blocked) return null;
    if (this.now() - (row.seen ?? row.created) > 36e5) this.db.run("UPDATE sessions SET seen = ? WHERE hash = ?", this.now(), row.hash);
    return this.#member(row.member_id);
  }

  devices(memberId, token) {
    const mine = token ? hash(String(token)) : "";
    return this.db.all("SELECT * FROM sessions WHERE member_id = ? ORDER BY COALESCE(seen, created) DESC", memberId)
      .map((s) => ({ id: s.pub, label: s.label || (s.app ? "App Deskby" : "Trình duyệt"), app: !!s.app, created: s.created, seen: s.seen ?? s.created, current: s.hash === mine }));
  }

  removeDevice(memberId, deviceId) {
    const pub = String(deviceId);
    const session = this.db.get("SELECT pub, device_pub FROM sessions WHERE member_id = ? AND pub = ?", memberId, pub);
    if (!session) throw new DeskbyError(404, "Không có thiết bị này");
    this.db.run("DELETE FROM sessions WHERE member_id = ? AND pub = ?", memberId, pub);
    this.db.run("DELETE FROM device_keys WHERE member_id = ? AND (session_pub = ? OR pub_key = ?)", memberId, pub, session.device_pub ?? "");
    this.emit("sessions");
    this.#changed();
  }

  /** Gắn khoá Ed25519 của thiết bị vào phiên hiện tại để lần sau mất kết nối hoặc nhập lại máy chủ sẽ tự nhận ra. */
  bindDeviceKey(memberId, token, { pubKey, signature, label = "" } = {}) {
    const { raw, key } = parseDeviceKey(pubKey);
    if (!verifyDeviceSig(key, `deskby-bind:${memberId}:${raw}`, signature)) throw new DeskbyError(400, "Chữ ký thiết bị không hợp lệ");
    const session = token && this.db.get("SELECT hash, pub, label FROM sessions WHERE member_id = ? AND hash = ?", memberId, hash(String(token)));
    if (!session) throw new DeskbyError(401, "Bạn cần đăng nhập lại");
    const now = this.now();
    const deviceLabel = cleanName(label) || session.label || "App Deskby";
    this.db.tx(() => {
      this.db.run("UPDATE sessions SET device_pub = ? WHERE hash = ?", raw, session.hash);
      this.db.run(`INSERT INTO device_keys (pub_key, member_id, session_pub, label, created, seen) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (pub_key) DO UPDATE SET member_id = excluded.member_id, session_pub = excluded.session_pub, label = excluded.label, seen = excluded.seen`,
      raw, memberId, session.pub, deviceLabel, now, now);
    });
    return { ok: true };
  }

  /** Bước 1 tự nhận ra thiết bị: nếu máy chủ có lưu khoá này thì cấp một chuỗi thử dùng một lần. */
  deviceChallenge(pubKey) {
    const { raw } = parseDeviceKey(pubKey);
    const row = this.db.get("SELECT d.member_id, m.blocked FROM device_keys d JOIN members m ON m.id = d.member_id WHERE d.pub_key = ?", raw);
    if (!row || row.blocked) return { known: false };
    const now = this.now();
    if (this.deviceChallenges.size >= MAX_DEVICE_CHALLENGES / 4) {
      for (const [k, v] of this.deviceChallenges) if (v.expires <= now) this.deviceChallenges.delete(k);
    }
    if (this.deviceChallenges.size >= MAX_DEVICE_CHALLENGES) {
      const oldest = this.deviceChallenges.keys().next().value;
      if (oldest) this.deviceChallenges.delete(oldest);
    }
    const challenge = randomBytes(24).toString("base64url");
    this.deviceChallenges.set(challenge, { pubKey: raw, memberId: row.member_id, expires: now + DEVICE_CHALLENGE_MS });
    return { known: true, challenge };
  }

  /** Bước 2 tự nhận ra thiết bị: xác minh chữ ký và cấp lại phiên cho đúng tài khoản cũ, không tốn thêm suất thiết bị. */
  resumeDevice({ pubKey, challenge, signature } = {}, { label = "", app = true } = {}) {
    const { raw, key } = parseDeviceKey(pubKey);
    const tokenKey = String(challenge ?? "");
    const entry = this.deviceChallenges.get(tokenKey);
    if (entry) this.deviceChallenges.delete(tokenKey);
    if (!entry || entry.expires < this.now() || entry.pubKey !== raw) return null;
    if (!verifyDeviceSig(key, `deskby-resume:${tokenKey}`, signature)) return null;
    const row = this.db.get("SELECT d.*, m.name, m.blocked FROM device_keys d JOIN members m ON m.id = d.member_id WHERE d.pub_key = ? AND d.member_id = ?", raw, entry.memberId);
    if (!row || row.blocked) return null;
    // Bỏ phiên cũ của chính thiết bị này trước khi mở phiên mới để không bao giờ bị đầy 5 thiết bị.
    if (row.session_pub) this.db.run("DELETE FROM sessions WHERE member_id = ? AND pub = ?", row.member_id, row.session_pub);
    this.db.run("DELETE FROM sessions WHERE member_id = ? AND device_pub = ?", row.member_id, raw);
    const token = this.openSession(row.member_id, { label: label || row.label || "App Deskby", app });
    const session = this.db.get("SELECT pub, label FROM sessions WHERE hash = ?", hash(token));
    const now = this.now();
    this.db.run("UPDATE sessions SET device_pub = ? WHERE hash = ?", raw, hash(token));
    this.db.run("UPDATE device_keys SET session_pub = ?, label = ?, seen = ? WHERE pub_key = ?", session?.pub ?? null, session?.label ?? row.label, now, raw);
    this.emit("sessions");
    return { token, memberId: row.member_id, name: row.name, rooms: this.#roomsOf(row.member_id).length };
  }

  // ---- Thêm thiết bị, và gộp hai tài khoản của cùng một người ----

  /** Mã dùng một lần để một máy khác vào cùng tài khoản. Tạo mã mới thì mã cũ thôi dùng được. */
  /** `approved`: người giữ máy chủ cấp cho ai mất hết thiết bị, nên không chờ máy cũ đồng ý. */
  createDeviceCode(memberId, { approved = false } = {}) {
    this.#member(memberId);
    this.db.run("DELETE FROM links WHERE member_id = ? AND status = 'code'", memberId);
    this.db.run("DELETE FROM links WHERE expires < ?", this.now() - DEVICE_CODE_MS);
    const code = newDeviceCode();
    const expires = this.now() + DEVICE_CODE_MS;
    this.db.run("INSERT INTO links (code_hash, member_id, expires, approved) VALUES (?, ?, ?, ?)", hash(code), memberId, expires, approved ? 1 : 0);
    return { code, expires };
  }

  #link(code) {
    const link = this.db.get("SELECT * FROM links WHERE status = 'code' AND code_hash = ? AND expires > ?", hash(cleanDeviceCode(code)), this.now());
    if (!link) throw new DeskbyError(410, "Mã này không đúng hoặc đã hết hạn. Tạo mã mới ở máy kia nhé.");
    return link;
  }

  #roomsOf = (id) => this.db.all("SELECT r.id, r.name FROM room_members x JOIN rooms r ON r.id = x.room_id WHERE x.member_id = ? AND r.deleted_at IS NULL ORDER BY r.id", id);

  /** `merge`: máy này đang có tài khoản khác đã ở trong phòng, nên phải chọn một tên. Bên nào chưa ở phòng nào thì coi như trống. */
  lookDeviceCode(code, member = null) {
    const link = this.#link(code);
    if (member?.id === link.member_id) throw new DeskbyError(400, "Máy này đã dùng tài khoản đó rồi");
    const owner = this.#member(link.member_id);
    const theirs = this.#roomsOf(owner.id).length;
    const mine = member ? this.#roomsOf(member.id).length : 0;
    return { name: owner.name, tag: owner.tag, rooms: theirs, merge: !!(theirs && mine), mine: member ? { name: member.name, tag: member.tag, rooms: mine } : null };
  }

  /** Máy mới nhập mã. Phải chờ máy cũ đồng ý; `keep`: "mine" giữ tên của máy này, "theirs" giữ tên bên kia. */
  claimDevice({ code, member = null, keep = "theirs" }, { label = "", app = false } = {}) {
    const look = this.lookDeviceCode(code, member);
    const link = this.#link(code);
    const claim = secret("may");
    this.db.run("UPDATE links SET status = 'asking', code_hash = NULL, claim_hash = ?, label = ?, app = ?, other_id = ?, keep = ?, expires = ? WHERE id = ?",
      hash(claim), cleanName(label) || (app ? "App Deskby" : "Trình duyệt"), app ? 1 : 0, member?.id ?? null, keep === "mine" ? "mine" : "theirs", this.now() + DEVICE_CODE_MS, link.id);
    if (link.approved) {
      // Đủ chỗ cho máy mới: bỏ máy lâu không dùng nhất.
      for (const old of this.db.all("SELECT hash FROM sessions WHERE member_id = ? ORDER BY COALESCE(seen, created) DESC LIMIT -1 OFFSET ?", link.member_id, MAX_DEVICES - 1)) this.db.run("DELETE FROM sessions WHERE hash = ?", old.hash);
      this.answerDevice(link.member_id, link.id, true);
    }
    this.#changed();
    return { claim, name: look.name };
  }

  /** Máy cũ trả lời. Đồng ý mà máy kia có tài khoản riêng thì gộp luôn, vì cả hai máy đều đã xác nhận. */
  answerDevice(memberId, linkId, accept) {
    const link = this.db.get("SELECT * FROM links WHERE id = ? AND member_id = ? AND status = 'asking' AND expires > ?", linkId, memberId, this.now());
    if (!link) throw new DeskbyError(410, "Yêu cầu này đã hết hạn");
    if (accept) {
      const other = link.other_id && this.db.get("SELECT * FROM members WHERE id = ? AND blocked = 0", link.other_id);
      if (link.other_id && !other) throw new DeskbyError(410, "Tài khoản ở máy kia không còn dùng được");
      if (other) {
        this.#merge(this.#member(memberId), other, link.keep);
      } else if (this.db.get("SELECT COUNT(*) AS n FROM sessions WHERE member_id = ?", memberId).n >= MAX_DEVICES) {
        throw new DeskbyError(409, `Tài khoản này đã có ${MAX_DEVICES} thiết bị, hãy gỡ bớt một máy trước`);
      }
    }
    this.db.run("UPDATE links SET status = ? WHERE id = ?", accept ? "yes" : "no", linkId);
    this.#changed();
  }

  /** Máy mới hỏi kết quả. Máy đã có tài khoản thì khoá cũ của nó dùng tiếp được; máy trắng nhận khoá mới, một lần. */
  deviceStatus(claim) {
    const link = this.db.get("SELECT * FROM links WHERE claim_hash = ?", hash(String(claim ?? "")));
    if (!link || (link.status === "asking" && link.expires < this.now())) throw new DeskbyError(410, "Yêu cầu này đã hết hạn");
    if (link.status !== "yes") return { status: link.status === "no" ? "no" : "wait" };
    this.db.run("DELETE FROM links WHERE id = ?", link.id);
    if (link.other_id) return { status: "yes", merged: true };
    const token = this.openSession(link.member_id, { label: link.label, app: !!link.app });
    this.#notify(link.member_id, null, `Đã thêm thiết bị "${link.label}" vào tài khoản của bạn. Không phải bạn thì gỡ ngay ở mục Thiết bị.`);
    this.#changed();
    return { status: "yes", token };
  }

  /** Dồn mọi thứ của hai tài khoản về một. Không tách lại được, nên sao lưu trước. */
  #merge(owner, other, keep) {
    const ownerRooms = this.#roomsOf(owner.id), otherRooms = this.#roomsOf(other.id);
    const devices = this.db.get("SELECT COUNT(*) AS n FROM sessions WHERE member_id IN (?, ?)", owner.id, other.id).n;
    if (devices > MAX_DEVICES) throw new DeskbyError(409, `Gộp lại sẽ có ${devices} thiết bị, tối đa ${MAX_DEVICES}. Gỡ bớt máy không dùng trước nhé`);
    const both = ownerRooms.length > 0 && otherRooms.length > 0;
    const [to, from] = !ownerRooms.length && otherRooms.length ? [other, owner] : [owner, other];
    const name = both ? (keep === "mine" ? other.name : owner.name) : to.name;
    if (both) this.backup?.();
    this.stations.get(from.id)?.close?.();
    this.stations.delete(from.id);
    this.apps.delete(from.id);
    this.#clear(`grace:${from.id}`);
    this.#clear(`wake:${from.id}`);
    this.db.tx(() => {
      const run = (sql, ...args) => this.db.run(sql, ...args);
      for (const x of this.db.all("SELECT * FROM room_members WHERE member_id = ?", from.id)) {
        const had = run("UPDATE room_members SET agent_joined = max(agent_joined, ?), room_admin = max(room_admin, ?), since_id = min(since_id, ?), agent_hint = max(agent_hint, ?) WHERE room_id = ? AND member_id = ?",
          x.agent_joined, x.room_admin, x.since_id, x.agent_hint, x.room_id, to.id).changes;
        if (had) run("DELETE FROM room_members WHERE room_id = ? AND member_id = ?", x.room_id, from.id);
        else run("UPDATE room_members SET member_id = ? WHERE room_id = ? AND member_id = ?", to.id, x.room_id, from.id);
      }
      run("INSERT INTO reads SELECT room_id, ?, last_id FROM reads WHERE member_id = ? ON CONFLICT (room_id, member_id) DO UPDATE SET last_id = max(last_id, excluded.last_id)", to.id, from.id);
      run("INSERT INTO usage SELECT ?, day, runs FROM usage WHERE member_id = ? ON CONFLICT (member_id, day) DO UPDATE SET runs = runs + excluded.runs", to.id, from.id);
      run("INSERT OR IGNORE INTO knowledge SELECT ?, name, text, updated FROM knowledge WHERE member_id = ?", to.id, from.id);
      run("INSERT OR IGNORE INTO mutes SELECT room_id, ? FROM mutes WHERE member_id = ?", to.id, from.id);
      run("INSERT OR IGNORE INTO bans SELECT room_id, ?, by_id, created FROM bans WHERE member_id = ?", to.id, from.id);
      for (const table of ["reads", "usage", "knowledge", "mutes", "bans"]) run(`DELETE FROM ${table} WHERE member_id = ?`, from.id);
      run("UPDATE jobs SET status = 'queued', run = run + 1 WHERE owner_id = ? AND status IN ('running', 'web')", from.id);
      for (const [table, column] of [["messages", "member_id"], ["messages", "pinned_by"], ["jobs", "owner_id"], ["jobs", "requester_id"], ["notices", "member_id"], ["sessions", "member_id"],
        ["asks", "member_id"], ["invites", "created_by"], ["invites", "used_by"], ["rooms", "created_by"], ["rooms", "deleted_by"], ["bans", "by_id"]]) run(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, to.id, from.id);
      // Gộp không được mở lại cửa đã đóng: bị mời ra khỏi phòng nào thì vẫn ở ngoài phòng đó, trừ phòng của chính mình.
      run("DELETE FROM bans WHERE member_id = ? AND room_id IN (SELECT id FROM rooms WHERE created_by = ?)", to.id, to.id);
      run("DELETE FROM room_members WHERE member_id = ? AND room_id IN (SELECT room_id FROM bans WHERE member_id = ?)", to.id, to.id);
      run("DELETE FROM asks WHERE member_id = ? AND status = 'wait' AND room_id IN (SELECT room_id FROM room_members WHERE member_id = ?)", to.id, to.id);
      run("DELETE FROM links WHERE member_id = ? AND status = 'code'", from.id);
      run("UPDATE links SET member_id = ? WHERE member_id = ?", to.id, from.id);
      run("UPDATE device_keys SET member_id = ? WHERE member_id = ?", to.id, from.id);
      run("DELETE FROM members WHERE id = ?", from.id); // Trước khi chép khoá sang, vì các cột khoá không được trùng.
      run(`UPDATE members SET name = ?, admin = max(admin, ?), guest = min(guest, ?), invited_only = min(invited_only, ?), password_hash = COALESCE(password_hash, ?), slack_id = COALESCE(slack_id, ?),
        station_hash = COALESCE(station_hash, ?), skills = CASE WHEN skills = '' THEN ? ELSE skills END WHERE id = ?`,
      name, from.admin, from.guest, from.invited_only, from.password_hash, from.slack_id, from.station_hash, from.skills, to.id);
    });
    if (both) {
      const text = owner.name === other.name ? `${fullName(owner)} và ${fullName(other)} giờ là một người.` : `${owner.name} và ${other.name} giờ là một người, dùng tên ${name}.`;
      for (const { id } of this.#roomsOf(to.id)) this.#say(id, "system", null, text);
    }
    this.emit("sessions");
    this.#dispatch(to.id);
  }

  /** Đăng xuất mọi nơi khác, và đổi mã riêng để link riêng cũ thôi dùng được. */
  endOtherSessions(memberId, token) {
    const keepHash = hash(String(token));
    const keep = this.db.get("SELECT pub, device_pub FROM sessions WHERE member_id = ? AND hash = ?", memberId, keepHash);
    const { changes } = this.db.run("DELETE FROM sessions WHERE member_id = ? AND hash <> ?", memberId, keepHash);
    this.db.run("DELETE FROM device_keys WHERE member_id = ? AND pub_key <> ?", memberId, keep?.device_pub ?? "");
    this.db.run("UPDATE members SET code_hash = NULL WHERE id = ?", memberId);
    this.emit("sessions");
    return changes;
  }

  /** Quản trị chặn một người khỏi cả Deskby: mất phiên, agent ngắt, không vào lại được bằng mã cũ. */
  setBlocked(adminId, memberId, blocked) {
    if (!this.#member(adminId).admin) throw new DeskbyError(403, "Chỉ quản trị chặn được người");
    const m = this.#member(memberId);
    if (m.admin) throw new DeskbyError(400, "Không chặn được quản trị");
    this.db.run("UPDATE members SET blocked = ? WHERE id = ?", blocked ? 1 : 0, memberId);
    if (blocked) {
      this.db.run("DELETE FROM sessions WHERE member_id = ?", memberId);
      this.db.run("DELETE FROM device_keys WHERE member_id = ?", memberId);
      for (const { room_id: roomId } of this.db.all("SELECT room_id FROM room_members WHERE member_id = ?", memberId)) this.#say(roomId, "system", null, `${m.name} đã bị quản trị chặn.`);
      this.db.run("DELETE FROM room_members WHERE member_id = ? AND room_id NOT IN (SELECT id FROM rooms WHERE created_by = ?)", memberId, memberId);
      this.db.run("UPDATE rooms SET closed = 1, visibility = 'hidden' WHERE created_by = ?", memberId);
      this.stations.get(memberId)?.close?.();
      this.emit("sessions");
    }
    this.#changed();
  }

  /** Đổi tên hiển thị của chính mình; giữ nguyên mã để không đổi cách gọi @agent. */
  renameMe(memberId, name) {
    const m = this.#member(memberId);
    const clean = this.#goodName(name);
    if (clean === m.name) return { name: clean };
    this.db.run("UPDATE members SET name = ? WHERE id = ?", clean, memberId);
    for (const { id } of this.#roomsOf(memberId)) this.#say(id, "system", null, `${m.name} đổi tên thành ${this.#called(id, memberId)}.`);
    this.#changed();
    return { name: clean };
  }

  /** Mã mới để vào từ máy khác; mã cũ thôi dùng được. */
  newCode(memberId) {
    const code = secret("nguoi");
    this.db.run("UPDATE members SET code_hash = ? WHERE id = ?", hash(code), memberId);
    return code;
  }

  // ---- Link mời ----

  /** Mỗi link cho đúng một người. Chỉ phòng ẩn mới cần: phòng khác thì gửi địa chỉ phòng là đủ. */
  createInvites(memberId, roomId, count = 1) {
    const room = this.#admin(memberId, roomId, true);
    if (room.visibility !== "hidden") throw new DeskbyError(400, "Phòng này không cần link mời, gửi địa chỉ phòng là được");
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > INVITES_AT_ONCE) throw new DeskbyError(400, `Mỗi lượt tạo từ 1 đến ${INVITES_AT_ONCE} link`);
    const tokens = Array.from({ length: n }, () => secret("moi"));
    for (const token of tokens) this.db.run("INSERT INTO invites (hash, room_id, created_by, created, expires, max_uses, pub) VALUES (?, ?, ?, ?, ?, 1, ?)",
      hash(token), roomId, memberId, this.now(), this.now() + INVITE_DAYS * 864e5, randomBytes(6).toString("hex"));
    this.#changed(roomId);
    return tokens;
  }

  /** Huỷ một link, hoặc mọi link chưa dùng của phòng. */
  revokeInvites(memberId, roomId, inviteId = null) {
    this.#admin(memberId, roomId);
    if (inviteId) this.db.run("DELETE FROM invites WHERE room_id = ? AND pub = ? AND used_at IS NULL", roomId, String(inviteId));
    else this.db.run("DELETE FROM invites WHERE room_id = ? AND used_at IS NULL", roomId);
    this.#changed(roomId);
  }

  /** Xem trước thì không mất lượt, nên Slack hay Zalo tự đọc link cũng không sao. Chính người đã dùng mở lại thì vẫn vào được. */
  lookInvite(token, member = null) {
    const row = this.db.get("SELECT i.*, r.name AS room, m.name AS by_name FROM invites i JOIN rooms r ON r.id = i.room_id JOIN members m ON m.id = i.created_by WHERE i.hash = ? AND r.closed = 0 AND r.deleted_at IS NULL", hash(String(token ?? "")));
    const inside = !!row && !!member && this.canSee(member.id, row.room_id);
    if (!row || (!inside && row.used_at === null && row.expires < this.now())) throw new DeskbyError(410, "Link mời đã hết hạn hoặc bị huỷ. Xin người mời link mới nhé.");
    if (!inside && row.used_at !== null) throw new DeskbyError(410, "Link này đã có người dùng. Mỗi link chỉ cho một người, xin link mới nhé.");
    return { roomId: row.room_id, room: row.room, by: row.by_name, inside };
  }

  /** Người mới chỉ cần khai tên, không hỏi mật khẩu máy chủ. Trả về khoá mới nếu là người mới. */
  joinInvite(token, member, { name = "", keepName = false, ...device } = {}) {
    const invite = this.lookInvite(token, member);
    if (invite.inside) return { roomId: invite.roomId };
    const clean = member ? member.name : this.#goodName(name);
    this.#warnSameName(invite.roomId, clean, member?.id, keepName);
    let session;
    if (!member) {
      member = this.#newMember(clean, { invitedOnly: !!this.serverPassword });
      session = this.openSession(member.id, device);
    }
    this.#enter(invite.roomId, member.id, `bằng link mời của ${invite.by}`);
    this.db.run("UPDATE invites SET uses = 1, used_by = ?, used_at = ? WHERE hash = ?", member.id, this.now(), hash(token));
    return { roomId: invite.roomId, token: session };
  }

  #goodName(name) {
    const clean = cleanName(name);
    if (!/[\p{L}\p{N}]/u.test(clean)) throw new DeskbyError(400, "Bạn điền tên giúp nhé");
    return clean;
  }

  /** Trùng tên thì nhắc chứ không cấm; `keepName` là người dùng đã chọn giữ. */
  #warnSameName(roomId, name, exceptId, keepName) {
    if (keepName) return;
    const same = this.db.get("SELECT 1 FROM room_members x JOIN members m ON m.id = x.member_id WHERE x.room_id = ? AND m.name = ? AND m.id <> ?", roomId, name, exceptId ?? "");
    if (same) throw new DeskbyError(409, `Phòng này đã có một người tên "${name}". Đổi tên cho dễ phân biệt, hoặc giữ tên này thì phòng sẽ hiện kèm mã.`, "same_name");
  }

  #newMember(name, { password = null, invitedOnly = false } = {}) {
    const base = slug(name).slice(0, 28).padEnd(2, "_");
    let id = /[a-z0-9]/.test(base) ? base : "ban";
    for (let n = 2; this.db.get("SELECT 1 FROM members WHERE id = ?", id); n++) id = `${/[a-z0-9]/.test(base) ? base : "ban"}_${n}`;
    this.db.run("INSERT INTO members (id, name, tag, guest, invited_only, password_hash) VALUES (?, ?, ?, 1, ?, ?)", id, name, this.db.freeTag(), invitedOnly ? 1 : 0, password);
    return this.#member(id);
  }

  /** Chỉ dùng trình duyệt thì không có agent riêng để đưa vào phòng. */
  #isWebOnly(member) {
    return !!(member?.guest && !member.station_hash) && !this.db.get("SELECT 1 FROM sessions WHERE member_id = ? AND app = 1", member.id);
  }

  /** Vào phòng thì agent vẫn tắt, chủ tự bật khi cần. */
  #enter(roomId, memberId, how) {
    if (this.canSee(memberId, roomId)) return false;
    if (this.db.get("SELECT 1 FROM bans WHERE room_id = ? AND member_id = ?", roomId, memberId)) throw new DeskbyError(403, "Admin đã mời bạn ra khỏi phòng này. Muốn vào lại thì nhờ admin bỏ chặn nhé.");
    const last = this.db.get("SELECT MAX(id) AS id FROM messages WHERE room_id = ?", roomId).id ?? 0;
    this.db.run("INSERT INTO room_members (room_id, member_id, since_id) VALUES (?, ?, ?)", roomId, memberId, last);
    this.#changed();
    this.#say(roomId, "system", null, `${this.#called(roomId, memberId)} đã vào phòng ${how}.`.replace(/ \.$/, "."));
    return true;
  }

  // ---- Tìm phòng và xin vào ----

  #listed = (room, member) => !room.closed && !room.deleted_at && room.visibility !== "hidden" && !(member.invited_only && this.serverPassword);

  /** Các phòng người này thấy được mà chưa ở trong. */
  directory(memberId) {
    const member = this.#member(memberId);
    return this.db.all(`SELECT r.*, (SELECT COUNT(*) FROM room_members WHERE room_id = r.id) AS people
      FROM rooms r WHERE r.closed = 0 AND r.deleted_at IS NULL AND r.visibility <> 'hidden' ORDER BY r.visibility = 'ask', r.id DESC`)
      .filter((r) => this.#listed(r, member) && !this.canSee(memberId, r.id))
      .slice(0, 100)
      .map((r) => ({ id: r.id, name: r.name, by: this.#called(r.id, r.created_by), people: r.people, kind: r.visibility,
        asked: !!this.db.get("SELECT 1 FROM asks WHERE room_id = ? AND member_id = ? AND status = 'wait' AND created > ?", r.id, memberId, this.now() - ASK_DAYS * 864e5) }));
  }

  /** Phòng ẩn trả lời giống hệt phòng không có, để không dò ra được. */
  #reach(memberId, roomId) {
    const room = this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NULL", roomId);
    if (!room || !this.#listed(room, this.#member(memberId)) || this.canSee(memberId, roomId)) throw new DeskbyError(404, "Không có phòng này");
    return room;
  }

  /** Phòng mở thì vào luôn. */
  join(memberId, roomId, { keepName = false } = {}) {
    const room = this.#reach(memberId, roomId);
    if (room.visibility !== "open") throw new DeskbyError(403, "Phòng này phải xin vào");
    this.#warnSameName(roomId, this.#member(memberId).name, memberId, keepName);
    this.#enter(roomId, memberId, "");
    return { roomId };
  }

  /** Phòng cần duyệt: gửi lời xin tới các admin của phòng. */
  ask(memberId, roomId, { note = "", keepName = false } = {}) {
    const room = this.#reach(memberId, roomId);
    const member = this.#member(memberId);
    if (room.visibility !== "ask") throw new DeskbyError(400, "Phòng này vào thẳng được, không cần xin");
    if (this.db.get("SELECT 1 FROM bans WHERE room_id = ? AND member_id = ?", roomId, memberId)) throw new DeskbyError(403, "Admin đã mời bạn ra khỏi phòng này. Muốn vào lại thì nhờ admin bỏ chặn nhé.");
    const since = this.now() - ASK_DAYS * 864e5;
    if (this.db.get("SELECT 1 FROM asks WHERE room_id = ? AND member_id = ? AND status = 'wait' AND created > ?", roomId, memberId, since)) return;
    if (this.db.get("SELECT 1 FROM asks WHERE room_id = ? AND member_id = ? AND status = 'no' AND decided > ?", roomId, memberId, this.now() - REFUSED_FOR)) throw new DeskbyError(403, "Admin phòng chưa đồng ý. Hãy nhắn trực tiếp cho họ, hoặc thử lại vào ngày mai.");
    if (this.db.get("SELECT COUNT(*) AS n FROM asks WHERE room_id = ? AND status = 'wait' AND created > ?", roomId, since).n >= ASKS_PER_ROOM) throw new DeskbyError(429, "Phòng này đang có quá nhiều người chờ duyệt, thử lại sau nhé");
    this.#warnSameName(roomId, member.name, memberId, keepName);
    this.db.run("INSERT INTO asks (room_id, member_id, name, note, created) VALUES (?, ?, ?, ?, ?)", roomId, memberId, member.name, String(note ?? "").trim().slice(0, 200), this.now());
    for (const { member_id: id } of this.#admins(roomId)) this.#notify(id, roomId, `${fullName(member)} xin vào phòng "${room.name}".`);
    this.#changed();
  }

  cancelAsk(memberId, roomId) {
    this.db.run("DELETE FROM asks WHERE room_id = ? AND member_id = ? AND status = 'wait'", roomId, memberId);
    this.#changed();
  }

  decideAsk(memberId, askId, accept) {
    const ask = this.db.get("SELECT * FROM asks WHERE id = ?", askId);
    if (!ask || !this.canSee(memberId, ask.room_id)) throw new DeskbyError(404, "Không có lời xin này");
    const room = this.#admin(memberId, ask.room_id);
    if (ask.status !== "wait") throw new DeskbyError(409, "Lời xin này đã được trả lời");
    if (accept) this.#enter(ask.room_id, ask.member_id, `do ${this.#called(ask.room_id, memberId)} duyệt`);
    this.db.run("UPDATE asks SET status = ?, decided = ? WHERE id = ?", accept ? "yes" : "no", this.now(), askId);
    this.#notify(ask.member_id, accept ? ask.room_id : null, accept ? `Bạn đã được vào phòng "${room.name}".` : `Admin chưa đồng ý cho bạn vào phòng "${room.name}".`);
    this.#changed();
  }

  setVisibility(memberId, roomId, visibility) {
    const room = this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NULL", roomId);
    // Quản lý tổng không vào được phòng của người khác, nhưng gỡ được một phòng xấu khỏi danh sách.
    if (!(room && visibility === "hidden" && room.visibility !== "hidden" && this.#member(memberId).admin)) this.#admin(memberId, roomId);
    if (!VISIBILITY.includes(visibility)) throw new DeskbyError(400, "Không hiểu lựa chọn này");
    if (room.visibility === visibility) return;
    this.db.run("UPDATE rooms SET visibility = ? WHERE id = ?", visibility, roomId);
    this.#say(roomId, "system", null, { open: "Phòng chuyển sang kiểu Mở: ai trong máy chủ cũng vào được. Agent trong phòng chỉ trả lời, không sửa mã.", ask: "Phòng chuyển sang kiểu Cần duyệt.", hidden: "Phòng chuyển sang kiểu Ẩn: chỉ vào được bằng link mời." }[visibility]);
    this.#changed();
  }

  /** Bật thì người vào sau chỉ thấy tin từ lúc họ vào. */
  setFromJoin(memberId, roomId, fromJoin) {
    this.#admin(memberId, roomId);
    this.db.run("UPDATE rooms SET from_join = ? WHERE id = ?", fromJoin ? 1 : 0, roomId);
    this.#changed(roomId);
  }

  memberByStation(key) {
    return (key && this.db.get("SELECT * FROM members WHERE blocked = 0 AND station_hash = ?", hash(key))) || null;
  }

  newStationKey(memberId) {
    const key = secret("tram");
    this.db.run("UPDATE members SET station_hash = ? WHERE id = ?", hash(key), memberId);
    this.stations.get(memberId)?.close?.();
    return key;
  }

  updateAgent(memberId, { skills, enabled, dailyLimit, slackId }) {
    const m = this.#member(memberId);
    const limit = dailyLimit === undefined ? m.daily_limit : Number(dailyLimit);
    if (!Number.isInteger(limit) || limit < 0 || limit > 1000) throw new DeskbyError(400, "Số lượt mỗi ngày phải từ 0 đến 1000");
    this.db.run("UPDATE members SET skills = ?, enabled = ?, daily_limit = ?, slack_id = ? WHERE id = ?",
      String(skills ?? m.skills).slice(0, 480), (enabled ?? !!m.enabled) ? 1 : 0, limit, slackId === undefined ? m.slack_id : slackId || null, memberId);
    this.#changed();
  }

  /** Chủ gọi agent dậy sau khi đã đăng nhập lại hoặc biết quota đã mở. */
  wake(memberId) {
    this.db.run("UPDATE members SET dead_reason = NULL, dead_until = NULL WHERE id = ?", memberId);
    this.#clear(`wake:${memberId}`);
    this.#changed();
    this.#dispatch(memberId);
  }

  // ---- Tài liệu cho trợ lí ----

  /** Trả về true nếu có chỗ giống mật khẩu hoặc khoá đã bị che. */
  addKnowledge(memberId, name, text) {
    const file = String(name ?? "").split(/[\\/]/).at(-1).trim().slice(0, 120);
    const body = String(text ?? "").trim();
    if (!file || !body) throw new DeskbyError(400, "Tài liệu trống");
    if (!/\.(md|txt|csv|json)$/i.test(file)) throw new DeskbyError(400, "Chỉ nhận file chữ: .md, .txt, .csv, .json");
    const used = this.db.get("SELECT COALESCE(SUM(LENGTH(text)), 0) AS n FROM knowledge WHERE member_id = ? AND name <> ?", memberId, file).n;
    if (used + body.length > MAX_KNOWLEDGE) throw new DeskbyError(400, `Tổng tài liệu tối đa ${MAX_KNOWLEDGE / 1000} nghìn chữ cái, hãy bớt lại`);
    const clean = maskSecrets(body);
    this.db.run("INSERT INTO knowledge VALUES (?, ?, ?, ?) ON CONFLICT (member_id, name) DO UPDATE SET text = excluded.text, updated = excluded.updated", memberId, file, clean, this.now());
    this.#changed();
    return clean !== body;
  }

  removeKnowledge(memberId, name) {
    this.db.run("DELETE FROM knowledge WHERE member_id = ? AND name = ?", memberId, String(name));
    this.#changed();
  }

  agentStatus(m) {
    const app = this.#appStatus(m);
    if (!m.enabled || !this.assistant) return app;
    const onDuty = ["ready", "busy"].includes(app.state);
    if (this.webDown) return onDuty ? app : { state: "dead", ...this.webDown };
    return { state: "ready", web: true, onDuty };
  }

  /** Agent trên máy của chủ: phiên trực trong app hoặc trạm chạy ngầm. */
  #appStatus(m) {
    if (!m.enabled) return { state: "off", reason: "Chủ đang tắt agent" };
    if (m.dead_reason) return { state: "dead", reason: m.dead_reason, until: m.dead_until ?? null };
    const inGrace = this.timers.has(`grace:${m.id}`);
    const working = this.db.get("SELECT 1 FROM jobs WHERE owner_id = ? AND status = 'running'", m.id);
    if (!this.stations.has(m.id) && !inGrace && !(this.apps.has(m.id) && working)) return { state: "dead", reason: m.station_hash ? "Máy tắt, hết quota hoặc phiên trực chưa mở" : "Chưa nối agent" };
    if (this.#runsToday(m.id) >= m.daily_limit) return { state: "dead", reason: `Đã dùng đủ ${m.daily_limit} lượt hôm nay` };
    return { state: working ? "busy" : "ready" };
  }

  // ---- Phòng ----

  createRoom(memberId, name, memberIds = [], { visibility = "ask" } = {}) {
    const clean = String(name ?? "").trim().slice(0, 120);
    if (!clean) throw new DeskbyError(400, "Phòng cần có tên");
    if (!VISIBILITY.includes(visibility)) throw new DeskbyError(400, "Không hiểu lựa chọn này");
    const ids = new Set([memberId, ...memberIds]);
    for (const id of ids) this.#reachable(memberId, id);
    if (this.db.get("SELECT COUNT(*) AS n FROM rooms WHERE created_by = ? AND created > ?", memberId, this.now() - 864e5).n >= ROOMS_PER_DAY) throw new DeskbyError(429, "Bạn tạo nhiều phòng quá, mai tạo tiếp nhé");
    const roomId = this.db.insert("INSERT INTO rooms (name, created_by, created, visibility) VALUES (?, ?, ?, ?)", clean, memberId, this.now(), visibility);
    for (const id of ids) this.db.run("INSERT INTO room_members (room_id, member_id, room_admin) VALUES (?, ?, ?)", roomId, id, id === memberId ? 1 : 0);
    this.#changed(roomId);
    return roomId;
  }

  /** Khách chỉ kéo được người đang chung phòng với mình, không dò hay làm phiền người lạ. */
  #reachable(memberId, id) {
    const m = this.#member(id);
    if (id !== memberId && this.#member(memberId).guest && !this.db.get("SELECT 1 FROM room_members a JOIN room_members b ON b.room_id = a.room_id WHERE a.member_id = ? AND b.member_id = ?", memberId, id)) throw new DeskbyError(404, "Không có người này");
    if (m.blocked) throw new DeskbyError(400, `${m.name} đang bị chặn`);
    return m;
  }

  /** Admin thêm thẳng người đang chung phòng khác với mình; thêm lại người từng bị mời ra là bỏ chặn. */
  invite(memberId, roomId, newId) {
    this.#admin(memberId, roomId, true);
    this.#reachable(memberId, newId);
    this.db.run("DELETE FROM bans WHERE room_id = ? AND member_id = ?", roomId, newId);
    this.#enter(roomId, newId, `do ${this.#called(roomId, memberId)} thêm`);
  }

  #admins = (roomId) => this.db.all("SELECT member_id FROM room_members WHERE room_id = ? AND room_admin = 1 ORDER BY member_id", roomId);

  /** Người giữ phòng nghỉ thì giao cho một admin khác. Trả về false nếu không còn ai. */
  #handOver(roomId, leavingId) {
    const next = this.#admins(roomId).find((x) => x.member_id !== leavingId);
    if (!next) return false;
    this.db.run("UPDATE rooms SET created_by = ? WHERE id = ?", next.member_id, roomId);
    return true;
  }

  /** Admin nào cũng chỉ định thêm được admin; riêng người giữ phòng mới thu lại được. */
  setRoomAdmin(memberId, roomId, targetId, on) {
    const room = this.#admin(memberId, roomId);
    if (!on && memberId !== room.created_by && memberId !== targetId) throw new DeskbyError(403, `Chỉ ${this.#called(roomId, room.created_by)} thu lại được quyền admin`);
    if (!on && targetId === room.created_by) throw new DeskbyError(400, "Không thu được quyền của người giữ phòng");
    if (!this.canSee(targetId, roomId)) throw new DeskbyError(404, "Người này không ở trong phòng");
    if (!this.db.run("UPDATE room_members SET room_admin = ? WHERE room_id = ? AND member_id = ? AND room_admin <> ?", on ? 1 : 0, roomId, targetId, on ? 1 : 0).changes) return;
    this.#say(roomId, "system", null, `${this.#called(roomId, targetId)} ${on ? "là admin của phòng" : "thôi làm admin của phòng"}.`);
    this.#changed();
  }

  /** Tự rời phòng, hoặc admin mời ai đó ra. Bị mời ra thì không vào lại được cho tới khi admin bỏ chặn. */
  removeMember(memberId, roomId, targetId) {
    const room = this.#room(memberId, roomId);
    const self = targetId === memberId;
    const target = this.db.get("SELECT * FROM room_members WHERE room_id = ? AND member_id = ?", roomId, targetId);
    if (!self) this.#admin(memberId, roomId);
    if (!target) throw new DeskbyError(404, "Người này không ở trong phòng");
    if (!self && targetId === room.created_by) throw new DeskbyError(403, "Không mời người giữ phòng ra được");
    if (!self && target.room_admin && memberId !== room.created_by) throw new DeskbyError(403, `Chỉ ${this.#called(roomId, room.created_by)} mời được admin khác ra`);
    if (self && targetId === room.created_by && !this.#handOver(roomId, targetId)) throw new DeskbyError(400, "Bạn là admin duy nhất. Chỉ định thêm một admin rồi hãy rời, hoặc đóng phòng.");
    const name = this.#called(roomId, targetId);
    const by = this.#called(roomId, memberId);
    this.db.run("DELETE FROM room_members WHERE room_id = ? AND member_id = ?", roomId, targetId);
    if (!self) this.db.run("INSERT OR REPLACE INTO bans VALUES (?, ?, ?, ?)", roomId, targetId, memberId, this.now());
    for (const job of this.db.all("SELECT * FROM jobs WHERE room_id = ? AND owner_id = ? AND status IN ('queued','asking','owner','dead')", roomId, targetId)) this.#setStatus(job, "dismissed");
    this.#say(roomId, "system", null, self ? `${name} đã rời phòng.` : `${by} đã mời ${name} ra khỏi phòng.`);
    this.#changed(); // Người vừa ra không còn nhận tin của phòng, báo riêng để danh sách phòng tự cập nhật.
  }

  unban(memberId, roomId, targetId) {
    this.#admin(memberId, roomId);
    this.db.run("DELETE FROM bans WHERE room_id = ? AND member_id = ?", roomId, targetId);
    this.#changed(roomId);
  }

  setMuted(memberId, roomId, muted) {
    this.#room(memberId, roomId);
    this.db.run(muted ? "INSERT OR IGNORE INTO mutes VALUES (?, ?)" : "DELETE FROM mutes WHERE room_id = ? AND member_id = ?", roomId, memberId);
    this.emit("read", memberId);
  }

  renameRoom(memberId, roomId, name) {
    this.#admin(memberId, roomId);
    const clean = String(name ?? "").trim().slice(0, 120);
    if (!clean) throw new DeskbyError(400, "Phòng cần có tên");
    this.db.run("UPDATE rooms SET name = ? WHERE id = ?", clean, roomId);
    this.#say(roomId, "system", null, `Phòng đổi tên thành "${clean}".`);
  }

  /** Chủ chọn agent tự trả lời mọi việc hợp với nó, hay chỉ khi được gọi tên. */
  setOnlyCalled(memberId, roomId, onlyCalled) {
    this.#room(memberId, roomId);
    this.db.run("UPDATE room_members SET only_called = ? WHERE room_id = ? AND member_id = ?", onlyCalled ? 1 : 0, roomId, memberId);
    this.#changed(roomId);
  }

  markRead(memberId, roomId, messageId) {
    this.#room(memberId, roomId);
    const id = Number(messageId);
    if (!Number.isInteger(id)) throw new DeskbyError(400, "Thiếu mã tin");
    const { changes } = this.db.run("INSERT INTO reads VALUES (?, ?, ?) ON CONFLICT (room_id, member_id) DO UPDATE SET last_id = excluded.last_id WHERE excluded.last_id > reads.last_id", roomId, memberId, id);
    if (changes) this.emit("read", memberId);
  }

  /** Chỉ chính chủ mới cho agent của mình vào hoặc ra. */
  setAgentJoined(memberId, roomId, joined) {
    this.#room(memberId, roomId, true);
    if (joined && this.#isWebOnly(this.#member(memberId))) throw new DeskbyError(403, "Tài khoản web không có agent cá nhân, hãy cài app Deskby Desktop");
    this.db.run("UPDATE room_members SET agent_hint = 1 WHERE room_id = ? AND member_id = ?", roomId, memberId); // Đã trả lời câu nhắc bật agent.
    if (!this.db.run("UPDATE room_members SET agent_joined = ? WHERE room_id = ? AND member_id = ? AND agent_joined <> ?", joined ? 1 : 0, roomId, memberId, joined ? 1 : 0).changes) return;
    this.#say(roomId, "system", null, `Agent của ${this.#called(roomId, memberId)} đã ${joined ? "vào" : "rời"} phòng.`);
  }

  setClosed(memberId, roomId, closed) {
    this.#admin(memberId, roomId);
    this.db.run("UPDATE rooms SET closed = ?, stale_warned_at = NULL, awake_at = ? WHERE id = ?", closed ? 1 : 0, this.now(), roomId);
    this.#say(roomId, "system", null, `${this.#called(roomId, memberId)} đã ${closed ? "đóng" : "mở lại"} phòng.`);
  }

  /** Xoá mềm phòng: ẩn ngay khỏi giao diện, giữ trong DB 7 ngày để chủ server khôi phục nếu xoá nhầm. */
  deleteRoom(memberId, roomId) {
    const me = this.#member(memberId);
    const room = this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NULL", roomId);
    if (!room) throw new DeskbyError(404, "Không có phòng này");
    if (!me.admin && !(room.created_by === memberId && this.canSee(memberId, roomId))) throw new DeskbyError(403, "Chỉ người giữ phòng hoặc quản lý tổng xoá được phòng");
    this.#softDeleteRoom(roomId, memberId);
    this.#changed();
  }

  #softDeleteRoom(roomId, by) {
    this.db.run("UPDATE rooms SET deleted_at = ?, deleted_by = ?, closed = 1, visibility = 'hidden' WHERE id = ?", this.now(), by, roomId);
    this.db.run("DELETE FROM invites WHERE room_id = ?", roomId);
    this.db.run("DELETE FROM asks WHERE room_id = ? AND status = 'wait'", roomId);
    for (const job of this.db.all("SELECT * FROM jobs WHERE room_id = ? AND status IN ('queued','asking','owner','dead','web','running')", roomId)) {
      this.#clear(`job:${job.id}`);
      this.#setStatus(job, "dismissed");
    }
  }

  /** Danh sách phòng đang nằm trong thùng rác 7 ngày (dành cho người host Deskby). */
  deletedRooms() {
    const purgeMs = this.purgeDays * 864e5;
    return this.db.all("SELECT id, name, created_by AS createdBy, deleted_at AS deletedAt, deleted_by AS deletedBy FROM rooms WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC")
      .map((r) => ({ ...r, purgeAt: r.deletedAt + purgeMs }));
  }

  /** Khôi phục phòng đã xoá mềm (chạy trực tiếp bởi người host Deskby trước hạn 7 ngày). */
  restoreRoom(roomId) {
    const room = this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NOT NULL", roomId);
    if (!room) throw new DeskbyError(404, "Không có phòng đã xoá này");
    this.db.run("UPDATE rooms SET deleted_at = NULL, deleted_by = NULL, stale_warned_at = NULL, closed = 0 WHERE id = ?", roomId);
    this.#changed();
    return { id: room.id, name: room.name };
  }

  /**
   * Quét định kỳ:
   * 1) Xoá vĩnh viễn phòng đã xoá mềm quá 7 ngày.
   * 2) Phòng 30 ngày không có tin nhắn mới -> gửi tin báo tự động; 7 ngày sau không ai phản hồi -> cất đi. Admin mở lại được, không mất gì.
   */
  sweepRooms() {
    const now = this.now();
    const purgeMs = this.purgeDays * 864e5;
    const staleMs = this.staleDays * 864e5;
    const graceMs = this.staleGraceDays * 864e5;
    let purged = 0;
    let warned = 0;
    let archived = 0;

    for (const { id } of this.db.all("SELECT id FROM rooms WHERE deleted_at IS NOT NULL AND deleted_at <= ?", now - purgeMs)) {
      this.db.run("DELETE FROM messages WHERE room_id = ?", id);
      this.db.run("DELETE FROM jobs WHERE room_id = ?", id);
      this.db.run("DELETE FROM asks WHERE room_id = ?", id);
      this.db.run("DELETE FROM invites WHERE room_id = ?", id);
      this.db.run("DELETE FROM reads WHERE room_id = ?", id);
      this.db.run("DELETE FROM room_members WHERE room_id = ?", id);
      this.db.run("UPDATE notices SET room_id = NULL WHERE room_id = ?", id);
      this.db.run("DELETE FROM rooms WHERE id = ?", id);
      if (this.uploadDir) rmSync(join(this.uploadDir, String(id)), { recursive: true, force: true });
      for (const k of [...this.memFiles.keys()]) if (k.startsWith(`${id}/`)) this.memFiles.delete(k);
      for (const table of ["bans", "mutes"]) this.db.run(`DELETE FROM ${table} WHERE room_id = ?`, id);
      purged += 1;
    }

    for (const room of this.db.all("SELECT * FROM rooms WHERE deleted_at IS NULL AND closed = 0")) {
      const last = Math.max(this.db.get("SELECT MAX(created) AS t FROM messages WHERE room_id = ? AND role <> 'system'", room.id)?.t ?? room.created, room.awake_at ?? 0);
      if (room.stale_warned_at) {
        if (last > room.stale_warned_at) {
          this.db.run("UPDATE rooms SET stale_warned_at = NULL WHERE id = ?", room.id);
        } else if (now - room.stale_warned_at >= graceMs) {
          this.db.run("UPDATE rooms SET closed = 1, stale_warned_at = NULL WHERE id = ?", room.id);
          this.#say(room.id, "system", null, "Phòng đã được cất đi vì lâu không có ai nhắn. Tin cũ vẫn còn, admin mở lại lúc nào cũng được.");
          archived += 1;
        }
      } else if (now - last >= staleMs) {
        this.#say(room.id, "system", null, "Phòng này đã 30 ngày không có tin nhắn mới. Nếu có bất kỳ ai phản hồi trong 7 ngày tới thì phòng sẽ được giữ lại; nếu không, phòng sẽ được cất đi, mở lại lúc nào cũng được.");
        this.db.run("UPDATE rooms SET stale_warned_at = ? WHERE id = ?", now, room.id);
        warned += 1;
      }
    }
    if (archived) this.#changed();
    return { purged, warned, archived };
  }

  /** Lưu ảnh đính kèm cho phòng (kiểm tra magic bytes thật, tối đa 5 MB). */
  saveAttachment(memberId, roomId, { data = "", name = "image" } = {}) {
    this.#room(memberId, roomId, true);
    const raw = String(data ?? "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!raw) throw new DeskbyError(400, "Ảnh trống");
    const buf = Buffer.from(raw, "base64");
    if (!buf.length || buf.length > MAX_IMAGE_BYTES) throw new DeskbyError(400, "Ảnh tối đa 5 MB");
    const kind = detectImage(buf);
    if (!kind) throw new DeskbyError(400, "Chỉ hỗ trợ ảnh PNG, JPG, WEBP hoặc GIF");
    const id = secret("anh");
    const fileName = String(name ?? "image").split(/[\\/]/).at(-1).trim().slice(0, 80) || `image${kind.ext}`;
    if (this.uploadDir) {
      const dir = join(this.uploadDir, String(roomId));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${id}${kind.ext}`), buf);
    } else {
      this.memFiles.set(`${roomId}/${id}`, { buf, mime: kind.mime });
    }
    return { id, mime: kind.mime, size: buf.length, name: fileName };
  }

  readAttachment(memberId, roomId, fileId) {
    const room = this.#room(memberId, roomId);
    if (!/^anh_[\w-]+$/.test(String(fileId ?? ""))) throw new DeskbyError(404, "Không có file này");
    const since = this.#since(room, memberId);
    if (since && this.#usesFile(roomId, fileId).some((m) => m.id <= since)) throw new DeskbyError(404, "Không có file này");
    if (!this.uploadDir) {
      const hit = this.memFiles.get(`${roomId}/${fileId}`);
      if (!hit) throw new DeskbyError(404, "Không có file này");
      return { buffer: hit.buf, mime: hit.mime };
    }
    for (const [ext, mime] of IMAGES) {
      try { return { buffer: readFileSync(join(this.uploadDir, String(roomId), `${fileId}${ext}`)), mime }; } catch { /* thử đuôi tiếp */ }
    }
    throw new DeskbyError(404, "Không có file này");
  }

  #usesFile = (roomId, fileId) => this.db.all("SELECT id, attachments FROM messages WHERE room_id = ? AND attachments IS NOT NULL", roomId).filter((m) => JSON.parse(m.attachments).some((f) => f.id === fileId));

  #dropFile(roomId, fileId) {
    this.memFiles.delete(`${roomId}/${fileId}`);
    if (this.uploadDir) for (const [ext] of IMAGES) rmSync(join(this.uploadDir, String(roomId), `${fileId}${ext}`), { force: true });
  }

  /** Ghim hoặc bỏ ghim một tin nhắn trong phòng. */
  pinMessage(memberId, roomId, messageId, pinned = true) {
    this.#room(memberId, roomId);
    const msg = this.db.get("SELECT id, role, pinned FROM messages WHERE id = ? AND room_id = ?", messageId, roomId);
    if (!msg || msg.role === "system") throw new DeskbyError(404, "Không có tin nhắn này");
    const next = pinned ? 1 : 0;
    if (msg.pinned === next) return;
    this.db.run("UPDATE messages SET pinned = ?, pinned_by = ?, pinned_at = ? WHERE id = ?", next, next ? memberId : null, next ? this.now() : null, messageId);
    this.#say(roomId, "system", null, `${this.#called(roomId, memberId)} đã ${next ? "ghim" : "bỏ ghim"} một tin nhắn.`);
  }

  /** Người gửi xoá tin của mình, admin xoá được mọi tin. Nội dung mất thật ở máy chủ, kể cả ảnh. */
  deleteMessage(memberId, roomId, messageId) {
    const room = this.#room(memberId, roomId);
    const msg = this.db.get("SELECT * FROM messages WHERE id = ? AND room_id = ? AND id > ?", messageId, roomId, this.#since(room, memberId));
    if (!msg || msg.role === "system") throw new DeskbyError(404, "Không có tin nhắn này");
    if (msg.deleted) return;
    if (msg.member_id !== memberId && !this.#isAdmin(memberId, roomId)) throw new DeskbyError(403, "Chỉ người gửi hoặc admin phòng xoá được tin này");
    this.db.run("UPDATE messages SET text = '', attachments = NULL, pinned = 0, deleted = 1 WHERE id = ?", messageId);
    // Tin khác còn dùng ảnh này thì giữ, để không ai xoá được ảnh của người khác bằng cách gửi lại rồi xoá.
    for (const file of msg.attachments ? JSON.parse(msg.attachments) : []) if (!this.#usesFile(roomId, file.id).length) this.#dropFile(roomId, file.id);
    // Việc sinh ra từ tin này giữ một bản chép, nên xoá cả ở đó.
    for (const job of this.db.all("SELECT * FROM jobs WHERE message_id = ?", messageId)) {
      if (["queued", "asking", "owner", "dead", "web"].includes(job.status)) this.#setStatus(job, "dismissed");
      this.db.run("UPDATE jobs SET text = '' WHERE id = ?", job.id);
    }
    this.#changed(roomId);
  }

  /** Tìm kiếm tin nhắn trong toàn bộ lịch sử phòng. */
  searchMessages(memberId, roomId, query) {
    const room = this.#room(memberId, roomId);
    const q = String(query ?? "").trim().slice(0, 120);
    if (!q) return [];
    const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    return this.db.all(`SELECT m.id, m.role, m.member_id, m.text, m.created, COALESCE(p.name, 'Người đã rời') AS name
      FROM messages m LEFT JOIN members p ON p.id = m.member_id
      WHERE m.room_id = ? AND m.id > ? AND m.role <> 'system' AND LOWER(m.text) LIKE LOWER(?) ESCAPE '\\'
      ORDER BY m.id DESC LIMIT 40`, roomId, this.#since(room, memberId), like);
  }

  // ---- Tin nhắn và chọn agent ----

  /** Trả về ngay sau khi lưu tin; `routed` xong khi đã chọn được agent. */
  post(memberId, roomId, text, attachments = []) {
    const room = this.#room(memberId, roomId, true);
    const body = String(text ?? "").trim();
    const files = Array.isArray(attachments)
      ? attachments.slice(0, MAX_ATTACHMENTS).filter((a) => a && /^anh_[\w-]+$/.test(String(a.id ?? ""))).map((a) => ({
          id: String(a.id), mime: String(a.mime ?? "image/png"), name: String(a.name ?? "image").slice(0, 80),
        }))
      : [];
    if (!body && !files.length) throw new DeskbyError(400, "Tin trống");
    if (body.length > MAX_TEXT) throw new DeskbyError(400, `Tin dài quá ${MAX_TEXT} chữ`);
    if (this.db.get("SELECT COUNT(*) AS n FROM messages WHERE member_id = ? AND role = 'human' AND created > ?", memberId, this.now() - 60000).n >= MESSAGES_PER_MINUTE) throw new DeskbyError(429, "Bạn gửi nhanh quá, chờ một phút nhé");
    if (room.stale_warned_at) this.db.run("UPDATE rooms SET stale_warned_at = NULL WHERE id = ?", roomId);
    const message = this.#say(roomId, "human", memberId, body, null, files);
    const routed = body ? this.#route(room, message).catch((error) => {
      console.error("Lỗi chọn agent:", error);
      this.#say(roomId, "system", null, "Deskby gặp lỗi khi chuyển việc, tin này chưa đến agent nào.");
    }) : Promise.resolve();
    return { message, routed };
  }

  async #route(room, message) {
    const joined = this.db.all("SELECT m.*, r.only_called FROM room_members r JOIN members m ON m.id = r.member_id WHERE r.room_id = ? AND r.agent_joined = 1 ORDER BY m.id", room.id);
    const mentioned = [...new Set([...message.text.matchAll(MENTION)].map((x) => x[1].toLowerCase()))];
    // Trả lời câu agent vừa hỏi lại thì việc cũ chạy tiếp, không tạo việc mới.
    const asking = this.db.get("SELECT * FROM jobs WHERE room_id = ? AND requester_id = ? AND status = 'asking' ORDER BY id DESC", room.id, message.member_id);
    const agents = joined.filter((m) => m.id !== message.member_id && !m.only_called);
    const called = joined.filter((m) => mentioned.includes(m.id));
    for (const id of mentioned) if (!called.some((m) => m.id === id)) this.#say(room.id, "system", null, `@agent-${id} chưa vào phòng này.`);
    if (mentioned.length ? !called.length : !agents.length && !asking) return;

    // Gemini gác cổng: xem tin nào cũng xem, kể cả tin gọi thẳng tên. Riêng chủ gọi agent của chính mình thì không cần gác.
    const targets = called.length ? called : agents.length ? agents : joined;
    let pick = null;
    if (this.coordinator && !(called.length && called.every((m) => m.id === message.member_id))) {
      pick = await this.#gate({ text: message.text, sender: this.#member(message.member_id).name, agents: targets }, room.id, message.member_id);
      if (this.closed) return;
      if (!pick) {
        // Không kiểm tra được thì không cho qua: một agent rõ ràng thì để chủ tự xem, còn lại nhờ gọi tên.
        if (called.length || agents.length === 1) for (const m of called.length ? called : agents) this.#createJob(room.id, message, m.id, message.member_id, 0, true);
        else this.#say(room.id, "system", null, "Lớp kiểm tra an toàn vẫn chưa chạy lại được nên tin này chưa tới agent nào. Lát nữa nhắn lại nhé.");
        return;
      }
    }
    if (pick?.harmful) {
      this.#say(room.id, "system", null, "Tin này trông không an toàn nên không chuyển cho agent nào. Nếu là nhầm thì nhắn trực tiếp cho người phụ trách nhé.");
      return;
    }
    if (called.length) {
      for (const m of called) this.#createJob(room.id, message, m.id, message.member_id, 0);
      return;
    }
    if (asking) return this.#start(asking);
    if (pick) {
      if (!pick.work) return;
      if (pick.target) this.#createJob(room.id, message, pick.target, message.member_id, 0, pick.needsOwner && pick.target !== message.member_id);
      else this.#say(room.id, "system", null, `Chưa rõ việc này của ai. Gọi thẳng tên giúp nhé: ${agents.map((a) => `@agent-${a.id}`).join(", ")}.`);
      return;
    }
    // Không có điều phối: chỉ tự giao khi không thể nhầm, tức phòng có đúng một agent.
    if (agents.length === 1) this.#createJob(room.id, message, agents[0].id, message.member_id, 0);
    else this.#say(room.id, "system", null, `Gọi tên agent cần nhờ giúp nhé: ${agents.map((a) => `@agent-${a.id}`).join(", ")}.`);
  }

  /** Hỏi Gemini, nghẽn thì chờ rồi thử lại. Trả về null khi vẫn không được. */
  async #gate(question, roomId, memberId) {
    if (!this.#gateQuota(memberId)) return null;
    for (let turn = 0; ; turn++) {
      try {
        return await this.coordinator.route(question);
      } catch (error) {
        console.warn(error.message);
        if (turn >= this.gateRetryMs.length || this.closed) return null;
        if (!turn) this.#say(roomId, "system", null, "Lớp kiểm tra an toàn đang nghẽn, tin sẽ tới agent ngay khi kiểm tra xong.");
        await new Promise((done) => { setTimeout(done, this.gateRetryMs[turn]).unref?.(); });
      }
    }
  }

  #gateQuota(memberId) {
    const day = this.#day();
    if (this.gateUse.day !== day) this.gateUse = { day, all: 0, members: new Map() };
    const used = (this.gateUse.members.get(memberId) ?? 0) + 1;
    this.gateUse.members.set(memberId, used);
    this.gateUse.all += 1;
    return used <= GATE_PER_DAY.member && this.gateUse.all <= GATE_PER_DAY.all;
  }

  #createJob(roomId, message, ownerId, requesterId, depth, needsOwner = false) {
    // Một người không được dồn việc cho agent của người khác; đếm ở đây nên không phụ thuộc Gemini.
    if (requesterId !== ownerId && this.db.get("SELECT COUNT(*) AS n FROM jobs WHERE requester_id = ? AND owner_id = ? AND created > ?", requesterId, ownerId, this.now() - JOB_WINDOW).n >= JOBS_PER_WINDOW) {
      this.#say(roomId, "system", null, `${this.#member(requesterId).name} đã nhờ agent của ${this.#member(ownerId).name} ${JOBS_PER_WINDOW} việc trong ${JOB_WINDOW / 60000} phút, tin này chưa chuyển. Chờ một lát rồi nhờ tiếp nhé.`);
      return null;
    }
    const id = this.db.insert("INSERT INTO jobs (room_id, message_id, owner_id, requester_id, text, status, depth, created) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)",
      roomId, message.id, ownerId, requesterId, message.text, depth, this.now());
    if (needsOwner) this.#toOwner(this.#job(id), "Việc này cần chính bạn quyết, nên chưa đưa cho agent.", null);
    else this.#start(this.#job(id));
    return id;
  }

  /** Agent trên máy của chủ biết nhiều nhất nên làm trước; máy không trực thì mới tới trợ lí web. */
  #start(job) {
    const owner = this.#member(job.owner_id);
    const onDuty = ["ready", "busy"].includes(this.#appStatus(owner).state);
    if (this.assistant && !this.webDown && job.tier !== "app" && !onDuty && owner.enabled) return this.#runWeb(job);
    this.#setStatus(job, "queued");
    this.#changed(job.room_id);
    this.#dispatch(job.owner_id);
  }

  async #runWeb(job) {
    const run = job.run + 1;
    this.db.run("UPDATE jobs SET status = 'web', run = ?, started = ? WHERE id = ?", run, this.now(), job.id);
    this.#changed(job.room_id);
    const knowledge = this.db.all("SELECT name, text FROM knowledge WHERE member_id = ? ORDER BY name", job.owner_id);
    const r = await Promise.resolve().then(() => this.assistant.answer(this.#payload(job, run), knowledge)).catch((error) => {
      console.error("Lỗi trợ lí web:", error);
      return { kind: "error", reason: "Trợ lí gặp lỗi" };
    });
    if (this.closed) return;
    const current = this.#job(job.id);
    if (current.status !== "web" || current.run !== run) return;
    if (["answer", "ask", "owner"].includes(r.kind)) return this.#finish(current, r);
    if (r.error) {
      const until = r.until ?? this.now() + 60000;
      this.webDown = { reason: r.reason, until };
      this.#timer("web", until - this.now(), () => { this.webDown = null; this.#changed(); });
    }
    if (["ready", "busy"].includes(this.#appStatus(this.#member(job.owner_id)).state)) {
      this.db.run("UPDATE jobs SET tier = 'app' WHERE id = ?", job.id);
      return this.#start(this.#job(job.id));
    }
    if (r.kind === "hard") this.#toOwner(current, r.situation || "Tài liệu bạn chia sẻ chưa đủ để trả lời.", r.suggestion || null);
    else this.#kill(current, r.reason, r.error ? this.webDown.until : null);
  }

  // ---- Hàng đợi và trạm ----

  /** Trạm báo có mặt. `running` là các việc trạm vẫn đang chạy dở khi mất kết nối. */
  attachStation(memberId, { send, close, engine = null, running = [], app = false }) {
    const old = this.stations.get(memberId);
    this.stations.set(memberId, { send, close });
    if (app) this.apps.add(memberId);
    else this.apps.delete(memberId);
    old?.send({ type: "replaced" });
    old?.close?.();
    this.#clear(`grace:${memberId}`);
    // Nối lại nghĩa là máy đã bật và chủ có thể đã đăng nhập lại; riêng hết quota thì vẫn đợi tới giờ mở.
    this.db.run("UPDATE members SET engine = ?, dead_reason = CASE WHEN dead_until IS NULL THEN NULL ELSE dead_reason END WHERE id = ?", engine, memberId);
    for (const job of this.db.all("SELECT * FROM jobs WHERE owner_id = ? AND status = 'running'", memberId)) {
      if (!running.includes(job.id)) this.db.run("UPDATE jobs SET status = 'queued' WHERE id = ?", job.id);
    }
    this.#changed();
    this.#dispatch(memberId);
    return () => {
      if (this.stations.get(memberId)?.send !== send) return;
      this.stations.delete(memberId);
      // Phiên trong app ngắt kết nối để làm việc là bình thường; hạn giờ của việc lo phần không phản hồi.
      const working = this.db.get("SELECT 1 FROM jobs WHERE owner_id = ? AND status = 'running'", memberId);
      if (!(this.apps.has(memberId) && working)) this.#startGrace(memberId);
      this.#changed();
    };
  }

  #startGrace(memberId) {
    this.#timer(`grace:${memberId}`, this.graceMs, () => {
      for (const job of this.db.all("SELECT * FROM jobs WHERE owner_id = ? AND status = 'running'", memberId)) this.#kill(job, "Máy tắt hoặc mất mạng");
      this.#changed();
      this.#dispatch(memberId);
    });
  }

  #dispatch(memberId) {
    for (;;) {
      const job = this.db.get("SELECT * FROM jobs WHERE owner_id = ? AND status = 'queued' ORDER BY id", memberId);
      if (!job) return;
      const status = this.#appStatus(this.#member(memberId));
      if (status.state === "busy") return;
      if (status.state !== "ready") {
        this.#kill(job, status.reason, status.until);
        continue;
      }
      const station = this.stations.get(memberId);
      if (!station) return; // Đang chờ trạm nối lại.
      const run = job.run + 1;
      this.db.run("UPDATE jobs SET status = 'running', run = ?, started = ? WHERE id = ?", run, this.now(), job.id);
      const day = this.#day();
      this.db.run("INSERT INTO usage VALUES (?, ?, 1) ON CONFLICT (member_id, day) DO UPDATE SET runs = runs + 1", memberId, day);
      const app = this.apps.has(memberId);
      this.#timer(`job:${job.id}`, app ? this.appTimeoutMs : this.timeoutMs, () => {
        const late = this.#job(job.id);
        if (late.status !== "running" || late.run !== run) return;
        this.stations.get(memberId)?.send({ type: "cancel", id: job.id, run });
        this.#kill(late, app ? "Phiên trực không phản hồi, có thể hết quota" : "Chạy quá lâu");
        this.#dispatch(memberId);
      });
      station.send({ type: "job", ...this.#payload(job, run) });
      this.#changed(job.room_id);
      return;
    }
  }

  #payload(job, run) {
    const room = this.db.get("SELECT * FROM rooms WHERE id = ?", job.room_id);
    const open = room.visibility === "open"; // Ai cũng vào được phòng mở, nên agent ở đó không sửa mã.
    const history = this.db.all("SELECT m.role, m.text, COALESCE(p.name, 'Người đã rời') AS name FROM messages m LEFT JOIN members p ON p.id = m.member_id WHERE m.room_id = ? AND m.role <> 'system' AND m.deleted = 0 AND m.id > ? ORDER BY m.id DESC LIMIT ?", job.room_id, this.#since(room, job.owner_id), HISTORY)
      .reverse().map((m) => ({ from: m.role === "agent" ? `Agent của ${m.name}` : m.name, text: m.text }));
    const others = this.db.all("SELECT m.id, m.name, m.skills FROM room_members r JOIN members m ON m.id = r.member_id WHERE r.room_id = ? AND r.agent_joined = 1 AND m.id <> ?", job.room_id, job.owner_id);
    return {
      id: job.id, run, text: job.text, instruction: job.instruction, build: !!job.build && !open, readOnly: open, room: room.name,
      owner: this.#member(job.owner_id).name, requester: this.#member(job.requester_id).name, history, others,
    };
  }

  /** Kết quả từ trạm: answer | ask | owner | error. Kết quả của lượt cũ bị bỏ qua. */
  result(memberId, jobId, run, r) {
    const job = this.db.get("SELECT * FROM jobs WHERE id = ? AND owner_id = ?", jobId, memberId);
    if (!job) throw new DeskbyError(404, "Không có việc này");
    if (job.status !== "running" || job.run !== run) return false;
    this.#clear(`job:${jobId}`);
    if (!this.stations.has(memberId)) this.#startGrace(memberId); // Chờ phiên trực nối lại.
    if (r.kind === "owner" || (["answer", "ask"].includes(r.kind) && r.text?.trim())) this.#finish(job, r);
    else {
      const reason = r.reason || "Agent trả về kết quả hỏng";
      if (r.error === "quota" || r.error === "auth") {
        const until = Number.isFinite(r.until) && r.until > this.now() ? r.until : null;
        this.db.run("UPDATE members SET dead_reason = ?, dead_until = ? WHERE id = ?", reason, until, memberId);
        if (until) this.#wakeAt(memberId, until);
        this.#kill(job, reason, until);
      } else this.#kill(job, reason);
    }
    this.#dispatch(memberId);
    return true;
  }

  #finish(job, r) {
    if (r.kind === "answer") this.#answer(job, r);
    // Chủ tự hỏi agent của mình thì câu đề xuất chính là câu trả lời, không bắt chủ duyệt cho chủ. Sửa mã thì vẫn chờ bấm.
    else if (r.kind === "owner" && !r.plan && r.suggestion?.trim() && job.requester_id === job.owner_id) this.#answer(job, { ...r, text: r.suggestion });
    else if (r.kind === "ask") {
      this.#setStatus(job, "asking");
      this.#say(job.room_id, "agent", job.owner_id, r.text, job.id);
    } else this.#toOwner(job, r.situation || "Agent không chắc nên hỏi bạn.", r.suggestion || null, !!r.plan && !!r.suggestion && !this.#isOpen(job.room_id));
  }

  #answer(job, r) {
    this.#setStatus(job, "done");
    const callId = r.call?.id?.toLowerCase();
    const callee = callId && callId !== job.owner_id && this.db.get("SELECT 1 FROM room_members WHERE room_id = ? AND member_id = ? AND agent_joined = 1", job.room_id, callId);
    this.#say(job.room_id, "agent", job.owner_id, r.text, job.id);
    if (!callee || !r.call.text?.trim()) return;
    const message = this.#say(job.room_id, "agent", job.owner_id, `@agent-${callId} ${r.call.text.trim()}`, job.id);
    if (job.depth + 1 > MAX_DEPTH) {
      this.#say(job.room_id, "system", null, `Các agent đã nhờ nhau ${MAX_DEPTH} lượt liền nên dừng ở đây. Một người trong phòng xem giúp nhé.`);
      this.#notify(job.owner_id, job.room_id, `Các agent nhờ nhau quá ${MAX_DEPTH} lượt trong phòng "${this.#roomName(job.room_id)}", cần người xem.`);
      return;
    }
    this.#createJob(job.room_id, message, callId, job.requester_id, job.depth + 1);
  }

  /** `plan`: đề xuất là cách sửa mã, chủ bấm cho làm thì agent mới sửa; không phải câu để gửi vào phòng. */
  #toOwner(job, situation, suggestion, plan = false) {
    this.db.run("UPDATE jobs SET situation = ?, suggestion = ?, plan = ?, build = 0 WHERE id = ?", situation, suggestion, plan ? 1 : 0, job.id);
    this.#setStatus(job, "owner");
    const owner = this.#member(job.owner_id);
    this.#say(job.room_id, "system", null, `Việc này cần ${owner.name} quyết, đã báo ${owner.name}.`);
    this.#notify(job.owner_id, job.room_id, `${this.#member(job.requester_id).name} cần bạn quyết trong phòng "${this.#roomName(job.room_id)}":\n> ${quote(job.text)}\n${situation}${suggestion ? `\n${plan ? "Cách sửa" : "Đề xuất"}: ${suggestion}` : ""}`);
  }

  #kill(job, reason, until = null) {
    this.#clear(`job:${job.id}`);
    this.db.run("UPDATE jobs SET reason = ? WHERE id = ?", reason, job.id);
    this.#setStatus(job, "dead");
    const owner = this.#member(job.owner_id);
    const back = until ? `, dự kiến dậy lúc ${clock(until)}` : "";
    const resting = ["dead", "off"].includes(this.agentStatus(owner).state);
    const state = `${resting ? "đã chết" : "chưa làm được việc này"} (${lower(reason)}${back})`;
    const message = this.#say(job.room_id, "system", null, `Agent của ${owner.name} ${state}. Đang chuyển tin cho ${owner.name}.`);
    this.#notify(job.owner_id, job.room_id,
      `Agent của bạn ${state}.\n${this.#member(job.requester_id).name} nhắn trong phòng "${this.#roomName(job.room_id)}":\n> ${quote(job.text)}`,
      (sent) => {
        const tail = sent === "sent" ? `Đã chuyển tin sang Slack của ${owner.name}.`
          : sent === "simulated" ? `Đã ghi tin cho ${owner.name} trên Deskby (chưa nối Slack).`
            : `Chưa chuyển được sang Slack, hãy nhắn trực tiếp cho ${owner.name}.`;
        this.db.run("UPDATE messages SET text = ? WHERE id = ?", `Agent của ${owner.name} ${state}. ${tail}`, message.id);
        this.#changed(job.room_id);
      });
  }

  // ---- Chủ quyết ----

  /**
   * approve: gửi đề xuất của agent; reply: chủ tự trả lời; instruct: dặn thêm rồi giao lại;
   * retry: giao lại việc agent chưa làm được; dismiss: bỏ qua; build: cho agent sửa mã theo cách đã đề xuất.
   */
  decide(memberId, jobId, action, text = "") {
    const job = this.db.get("SELECT * FROM jobs WHERE id = ? AND owner_id = ?", jobId, memberId);
    if (!job) throw new DeskbyError(404, "Không có việc này");
    if (!["owner", "dead"].includes(job.status)) throw new DeskbyError(409, "Việc này không còn chờ bạn quyết");
    const body = String(text).trim();
    if (["reply", "instruct"].includes(action) && !body) throw new DeskbyError(400, "Bạn chưa viết nội dung");
    if (action === "approve") {
      if (!job.suggestion) throw new DeskbyError(400, "Việc này không có đề xuất để duyệt");
      if (job.plan) throw new DeskbyError(400, "Đây là đề xuất sửa mã, mở phòng trong app Deskby để cho agent làm");
      this.#setStatus(job, "done");
      this.#say(job.room_id, "agent", memberId, job.suggestion, job.id);
    } else if (action === "reply") {
      this.#setStatus(job, "done");
      this.#say(job.room_id, "human", memberId, body, job.id);
    } else if (action === "build") {
      if (!job.plan) throw new DeskbyError(400, "Việc này không có cách sửa để làm");
      if (this.#isOpen(job.room_id)) throw new DeskbyError(403, "Phòng Mở không cho agent sửa mã");
      this.db.run("UPDATE jobs SET build = 1, tier = 'app' WHERE id = ?", jobId);
      this.#say(job.room_id, "system", null, `${this.#member(memberId).name} đã đồng ý, agent đang sửa trên nhánh riêng.`);
      this.#start(this.#job(jobId));
    } else if (action === "instruct" || action === "retry") {
      if (body) this.db.run("UPDATE jobs SET instruction = ? WHERE id = ?", body, jobId);
      if (action === "instruct") this.db.run("UPDATE jobs SET build = 0 WHERE id = ?", jobId);
      this.db.run("UPDATE jobs SET tier = NULL WHERE id = ?", jobId);
      this.#start(this.#job(jobId));
    } else if (action === "dismiss") {
      this.#setStatus(job, "dismissed");
      this.#changed(job.room_id);
    } else throw new DeskbyError(400, "Không hiểu lựa chọn này");
  }

  // ---- Dữ liệu cho màn hình ----

  view(memberId) {
    const me = this.#member(memberId);
    const rooms = this.db.all(`SELECT r.*, x.room_admin, x.agent_joined, EXISTS (SELECT 1 FROM mutes WHERE room_id = r.id AND member_id = x.member_id) AS muted, (SELECT MAX(id) FROM messages WHERE room_id = r.id) AS last_id,
      (SELECT id FROM messages WHERE room_id = r.id AND role <> 'system' AND deleted = 0 AND id > CASE r.from_join WHEN 1 THEN x.since_id ELSE 0 END ORDER BY id DESC LIMIT 1) AS talk_id,
      (SELECT COUNT(*) FROM messages WHERE room_id = r.id AND role <> 'system' AND deleted = 0 AND member_id <> x.member_id AND id > max(COALESCE(d.last_id, 0), CASE r.from_join WHEN 1 THEN x.since_id ELSE 0 END)) AS unread
      FROM rooms r JOIN room_members x ON x.room_id = r.id LEFT JOIN reads d ON d.room_id = r.id AND d.member_id = x.member_id WHERE x.member_id = ? AND r.deleted_at IS NULL ORDER BY r.closed, last_id DESC`, memberId);
    const inbox = this.db.all(`SELECT j.id, j.room_id, j.text, j.status, j.situation, j.suggestion, j.plan, j.reason, j.created, r.name AS room, COALESCE(p.name, 'Người đã rời') AS requester
      FROM jobs j JOIN rooms r ON r.id = j.room_id LEFT JOIN members p ON p.id = j.requester_id WHERE j.owner_id = ? AND r.deleted_at IS NULL AND j.status IN ('owner','dead') ORDER BY j.id DESC`, memberId);
    const talk = (id) => (id ? this.db.get("SELECT m.id, m.role, m.member_id AS memberId, m.text, m.created, COALESCE(p.name, 'Người đã rời') AS name FROM messages m LEFT JOIN members p ON p.id = m.member_id WHERE m.id = ?", id) : null);
    // Người vào bằng link chỉ thấy những người chung phòng với mình.
    const people = me.guest
      ? this.db.all("SELECT DISTINCT m.* FROM members m JOIN room_members a ON a.member_id = m.id JOIN room_members b ON b.room_id = a.room_id JOIN rooms r ON r.id = a.room_id WHERE b.member_id = ? AND r.deleted_at IS NULL ORDER BY m.name", memberId)
      : this.db.all("SELECT * FROM members ORDER BY name");
    const shown = labels(people);
    const today = new Date(this.now()).setHours(0, 0, 0, 0);
    const count = (status) => this.db.get("SELECT COUNT(*) AS n FROM jobs WHERE owner_id = ? AND status = ? AND created >= ?", memberId, status, today).n;
    return {
      me: { id: me.id, name: me.name, tag: me.tag, locked: !!(me.invited_only && this.serverPassword), admin: !!me.admin, guest: !!me.guest, webOnly: this.#isWebOnly(me), hasCode: !!me.code_hash, hasPassword: !!me.password_hash, skills: me.skills, enabled: !!me.enabled, dailyLimit: me.daily_limit, slackId: me.slack_id, engine: me.engine, sessions: this.db.get("SELECT COUNT(*) AS n FROM sessions WHERE member_id = ?", me.id).n, maxDevices: MAX_DEVICES,
        runsToday: this.#runsToday(me.id), agent: this.agentStatus(me), doneToday: count("done"), waiting: inbox.length,
        knowledge: this.db.all("SELECT name, LENGTH(text) AS size, updated FROM knowledge WHERE member_id = ? ORDER BY name", memberId) },
      members: people.map((m) => ({ id: m.id, name: shown.get(m.id), tag: m.tag, guest: !!m.guest, webOnly: this.#isWebOnly(m), online: this.isOnline(m.id), skills: m.skills, engine: m.engine, agent: this.agentStatus(m) })),
      rooms: rooms.map((r) => ({ id: r.id, name: r.name, closed: !!r.closed, kind: r.visibility, admin: !!r.room_admin, agentJoined: !!r.agent_joined, muted: !!r.muted, unread: r.unread, created: r.created, lastId: r.last_id, last: talk(r.talk_id) })),
      inbox,
      links: this.db.all("SELECT l.id, l.label, l.app, l.keep, l.other_id FROM links l WHERE l.member_id = ? AND l.status = 'asking' AND l.expires > ? ORDER BY l.id", memberId, this.now()).map((l) => this.#linkCard(l, me)),
      asks: this.db.all(`SELECT a.id, a.room_id, m.name || ' #' || m.tag AS name, a.note, a.created, r.name AS room FROM asks a JOIN rooms r ON r.id = a.room_id JOIN members m ON m.id = a.member_id
        JOIN room_members x ON x.room_id = r.id AND x.room_admin = 1 WHERE x.member_id = ? AND r.closed = 0 AND r.deleted_at IS NULL AND a.status = 'wait' AND a.created > ? ORDER BY a.id`, memberId, this.now() - ASK_DAYS * 864e5),
      notices: this.db.all("SELECT id, room_id, text, status, created FROM notices WHERE member_id = ? ORDER BY id DESC LIMIT 20", memberId),
      coordinator: !!this.coordinator,
      assistant: !!this.assistant,
      url: this.publicUrl, // App của mọi người tự chuyển theo địa chỉ này.
    };
  }

  #linkCard(link, me) {
    const other = link.other_id && this.db.get("SELECT * FROM members WHERE id = ?", link.other_id);
    const rooms = other ? this.#roomsOf(other.id).length : 0;
    const merge = rooms > 0 && this.#roomsOf(me.id).length > 0;
    return { id: link.id, label: link.label, app: !!link.app, merge: merge ? { name: fullName(other), rooms, keep: link.keep === "mine" ? other.name : me.name } : null };
  }

  viewRoom(memberId, roomId) {
    const room = this.#room(memberId, roomId);
    const since = this.#since(room, memberId);
    const admin = this.#isAdmin(memberId, roomId);
    const rows = (where, tail) => this.db.all(`SELECT m.*, COALESCE(p.name, 'Người đã rời') AS name, p.tag FROM messages m LEFT JOIN members p ON p.id = m.member_id WHERE m.room_id = ? AND m.id > ? ${where} ORDER BY ${tail}`, roomId, since);
    const messages = rows("", "m.id DESC LIMIT 300").reverse();
    const pinned = rows("AND m.pinned = 1", "m.pinned_at DESC, m.id DESC LIMIT 20");
    const inside = this.db.all("SELECT x.*, p.name, p.tag FROM room_members x JOIN members p ON p.id = x.member_id WHERE x.room_id = ?", roomId);
    // Trùng tên thì tính cả người đã rời mà tin còn ở đây.
    const people = new Map(inside.map((m) => [m.member_id, { id: m.member_id, name: m.name, tag: m.tag }]));
    for (const m of [...messages, ...pinned]) if (m.tag && !people.has(m.member_id)) people.set(m.member_id, { id: m.member_id, name: m.name, tag: m.tag });
    const shown = labels([...people.values()]);
    const formatMsg = (m) => ({
      id: m.id, role: m.role, member_id: m.member_id, text: m.text, job_id: m.job_id, created: m.created, name: shown.get(m.member_id) ?? m.name,
      pinned: !!m.pinned, deleted: !!m.deleted, attachments: m.attachments ? JSON.parse(m.attachments) : [],
    });
    const mine = inside.find((m) => m.member_id === memberId);
    return {
      id: room.id, name: room.name, closed: !!room.closed, createdBy: room.created_by, visibility: room.visibility, admin, fromJoin: !!room.from_join, cutOff: since > 0,
      agentJoined: !!mine.agent_joined, agentHint: !mine.agent_hint && !mine.agent_joined, muted: !!this.db.get("SELECT 1 FROM mutes WHERE room_id = ? AND member_id = ?", roomId, memberId),
      link: this.publicUrl && room.visibility !== "hidden" ? `${this.publicUrl}/#phong-${room.id}` : null,
      readId: this.db.get("SELECT last_id FROM reads WHERE room_id = ? AND member_id = ?", roomId, memberId)?.last_id ?? 0,
      members: inside.map((m) => ({ id: m.member_id, name: shown.get(m.member_id), agentJoined: !!m.agent_joined, onlyCalled: !!m.only_called, admin: !!m.room_admin })),
      messages: messages.map(formatMsg), pinned: pinned.map(formatMsg),
      // Tình huống và đề xuất chỉ chủ thấy, vì có thể chứa thông tin riêng.
      jobs: this.db.all("SELECT id, message_id, owner_id, status, started, finished FROM jobs WHERE room_id = ? ORDER BY id DESC LIMIT 100", roomId),
      ...(admin && {
        invites: this.db.all("SELECT i.pub AS id, i.created, i.expires, i.used_at AS usedAt, m.name || ' #' || m.tag AS usedBy FROM invites i LEFT JOIN members m ON m.id = i.used_by WHERE i.room_id = ? AND (i.used_at IS NOT NULL OR i.expires > ?) ORDER BY i.created DESC, i.pub LIMIT 60", roomId, this.now()),
        bans: this.db.all("SELECT b.member_id AS id, m.name || ' #' || m.tag AS name, b.created FROM bans b JOIN members m ON m.id = b.member_id WHERE b.room_id = ? ORDER BY b.created DESC", roomId),
      }),
    };
  }

  canSee(memberId, roomId) {
    return !roomId || !!this.db.get("SELECT 1 FROM room_members rm JOIN rooms r ON r.id = rm.room_id WHERE rm.room_id = ? AND rm.member_id = ? AND r.deleted_at IS NULL", roomId, memberId);
  }

  // ---- Phần dùng chung ----

  #member(id) {
    const m = this.db.get("SELECT * FROM members WHERE id = ?", id);
    if (!m) throw new DeskbyError(404, "Không có người này");
    return m;
  }

  #room(memberId, roomId, mustBeOpen = false) {
    const room = this.canSee(memberId, roomId) && this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NULL", roomId);
    if (!room) throw new DeskbyError(404, "Không có phòng này");
    if (mustBeOpen && room.closed) throw new DeskbyError(409, "Phòng đã đóng");
    return room;
  }

  #isAdmin = (memberId, roomId) => !!this.db.get("SELECT 1 FROM room_members WHERE room_id = ? AND member_id = ? AND room_admin = 1", roomId, memberId);
  #isOpen = (roomId) => this.db.get("SELECT visibility FROM rooms WHERE id = ?", roomId).visibility === "open";

  #admin(memberId, roomId, mustBeOpen = false) {
    const room = this.#room(memberId, roomId, mustBeOpen);
    if (!this.#isAdmin(memberId, roomId)) throw new DeskbyError(403, "Chỉ admin phòng làm được việc này");
    return room;
  }

  /** Tin có số lớn hơn mức này thì người đó mới đọc được. */
  #since = (room, memberId) => (room.from_join ? this.db.get("SELECT since_id FROM room_members WHERE room_id = ? AND member_id = ?", room.id, memberId)?.since_id ?? 0 : 0);

  /** Tên gọi trong phòng: có người trùng y hệt thì kèm mã. */
  #called(roomId, memberId) {
    const m = this.#member(memberId);
    return this.db.get("SELECT 1 FROM room_members x JOIN members o ON o.id = x.member_id WHERE x.room_id = ? AND o.name = ? AND o.id <> ?", roomId, m.name, memberId) ? fullName(m) : m.name;
  }

  #roomName = (id) => this.db.get("SELECT name FROM rooms WHERE id = ?", id).name;
  #job = (id) => this.db.get("SELECT * FROM jobs WHERE id = ?", id);
  #day = () => new Date(this.now()).toLocaleDateString("sv-SE");
  #runsToday = (id) => this.db.get("SELECT runs FROM usage WHERE member_id = ? AND day = ?", id, this.#day())?.runs ?? 0;

  #setStatus(job, status) {
    this.db.run("UPDATE jobs SET status = ?, finished = ? WHERE id = ?", status, ["done", "dead", "dismissed"].includes(status) ? this.now() : null, job.id);
  }

  #say(roomId, role, memberId, text, jobId = null, attachments = []) {
    const body = String(text).slice(0, MAX_TEXT);
    const filesJson = attachments.length ? JSON.stringify(attachments) : null;
    const id = this.db.insert("INSERT INTO messages (room_id, role, member_id, text, job_id, created, attachments) VALUES (?, ?, ?, ?, ?, ?, ?)", roomId, role, memberId, body, jobId, this.now(), filesJson);
    this.#changed(roomId);
    return { id, room_id: roomId, role, member_id: memberId, text: body, attachments };
  }

  #notify(memberId, roomId, text, done = () => {}) {
    const body = this.baseUrl ? `${text}\n${this.baseUrl}/#phong-${roomId}` : text;
    const id = this.db.insert("INSERT INTO notices (member_id, room_id, text, status, created) VALUES (?, ?, ?, 'sending', ?)", memberId, roomId, body, this.now());
    this.slack.send(this.#member(memberId).slack_id, body).then((status) => {
      this.db.run("UPDATE notices SET status = ? WHERE id = ?", status, id);
      done(status);
      this.#changed();
    }).catch((error) => console.error("Lỗi báo tin:", error));
  }

  #wakeAt(memberId, until) {
    this.#timer(`wake:${memberId}`, Math.max(0, until - this.now()), () => this.wake(memberId));
  }

  #timer(key, ms, fn) {
    this.#clear(key);
    // setTimeout chỉ nhận tối đa khoảng 24 ngày.
    const t = setTimeout(() => { this.timers.delete(key); fn(); }, Math.min(ms, 2 ** 31 - 1));
    t.unref?.();
    this.timers.set(key, t);
  }

  #clear(key) {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
  }

  #changed(roomId = null) {
    this.emit("changed", roomId);
  }
}

const slug = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const quote = (s) => s.slice(0, 2500).replaceAll("\n", "\n> ");
const clock = (ms) => new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
