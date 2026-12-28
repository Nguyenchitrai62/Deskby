import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { maskSecrets } from "../../plugins/paseo-office/server/mask.mjs";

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
const INVITE_USES = 30;
const ASK_DAYS = 7;
const ASKS_PER_ROOM = 30;
const REFUSED_FOR = 24 * 36e5;
const CLAIM_MS = 10 * 60000;
const SESSION_IDLE = 60 * 864e5; // Phiên bỏ không 60 ngày thì hết hạn.
const ROOMS_PER_DAY = 20;
const PUBLIC_ROOMS = 5;
const MIN_PASSWORD = 6;
const MAX_PASSWORD = 128;
export const STALE_DAYS = 30;
export const STALE_GRACE_DAYS = 7;
export const PURGE_DAYS = 7;
export const GATE_PER_DAY = { member: 300, all: 3000 }; // Giữ khoá Gemini khỏi bị người lạ dùng cạn.
export const VISIBILITY = ["hidden", "lan", "public"];
export const GATE_RETRY_MS = [15000, 60000];
const hash = (text) => createHash("sha256").update(text).digest("hex");
const secret = (prefix) => `${prefix}_${randomBytes(24).toString("base64url")}`;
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

function checkPassword(password) {
  const value = String(password ?? "");
  if (value.length < MIN_PASSWORD) throw new OfficeError(400, "Mật khẩu cần ít nhất 6 ký tự");
  if (value.length > MAX_PASSWORD) throw new OfficeError(400, "Mật khẩu quá dài");
  return value;
}

export class OfficeError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Trạng thái một việc:
 * web (trợ lí Gemini đang làm) -> done | asking (chờ người gửi) | owner (chờ chủ) | dead (đã chuyển Slack) | dismissed
 * Quá tầm trợ lí web, hoặc Office chưa có khoá Gemini: queued -> running trên máy chủ agent -> như trên.
 */
function detectImage(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: "image/png", ext: ".png" };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: ".jpg" };
  if (buf.length >= 6 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return { mime: "image/gif", ext: ".gif" };
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return { mime: "image/webp", ext: ".webp" };
  return null;
}

export class Office extends EventEmitter {
  constructor({ db, coordinator = null, assistant = null, slack, now = Date.now, graceMs = 30000, timeoutMs = 7 * 60000, appTimeoutMs = 5 * 60000, gateRetryMs = GATE_RETRY_MS, staleDays = STALE_DAYS, staleGraceDays = STALE_GRACE_DAYS, purgeDays = PURGE_DAYS, uploadDir = null, publicUrl = null, baseUrl = "" }) {
    super();
    Object.assign(this, { db, coordinator, assistant, slack, now, graceMs, timeoutMs, appTimeoutMs, gateRetryMs, staleDays, staleGraceDays, purgeDays, uploadDir, baseUrl, publicUrl });
    this.stations = new Map();
    this.online = new Map();
    this.memFiles = new Map();
    // Những agent là phiên đang mở trong app: nhận việc xong thì ngắt kết nối, làm xong mới nối lại.
    this.apps = new Set();
    this.timers = new Map();
    this.gateUse = { day: "", all: 0, members: new Map() };
    this.webDown = null; // { reason, until } khi khoá Gemini đang nghẽn
    // Tài khoản tạo trên web không có agent cá nhân trên máy, dọn lại nếu lỡ bật từ bản cũ.
    db.run("UPDATE room_members SET agent_joined = 0 WHERE member_id IN (SELECT id FROM members WHERE guest = 1 AND password_hash IS NOT NULL AND station_hash IS NULL)");
    // Office vừa mở lại: việc đang chạy có thể vẫn chạy ở trạm, chờ trạm nối lại rồi mới kết luận.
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
    if (!/^[a-z0-9_]{2,32}$/.test(id ?? "")) throw new OfficeError(400, "Mã người chỉ gồm chữ thường không dấu, số và dấu _");
    if (!name?.trim()) throw new OfficeError(400, "Thiếu tên");
    if (this.db.get("SELECT 1 FROM members WHERE id = ?", id)) throw new OfficeError(409, "Mã người này đã có");
    const code = secret("nguoi");
    this.db.run("INSERT INTO members (id, name, admin, code_hash, slack_id, skills) VALUES (?, ?, ?, ?, ?, ?)", id, name.trim(), admin ? 1 : 0, hash(code), slackId || null, skills);
    this.#changed();
    return code;
  }

  login(code) {
    const m = this.db.get("SELECT id FROM members WHERE blocked = 0 AND code_hash = ?", hash(String(code ?? "")));
    if (!m) throw new OfficeError(401, "Mã không đúng");
    return this.openSession(m.id);
  }

  /** Đăng ký tài khoản web mới: lưu bản băm mật khẩu ở server, không lưu ở trình duyệt. */
  registerWeb({ name, password }) {
    const clean = this.#freeName(name);
    const pass = checkPassword(password);
    const member = this.#newGuest(clean, hashPassword(pass));
    const token = this.openSession(member.id);
    this.#changed();
    return { token, memberId: member.id };
  }

  /** Đăng nhập bằng tên hiển thị (hoặc mã) và mật khẩu đã đặt. */
  loginPassword(name, password) {
    const key = slug(String(name ?? ""));
    const raw = String(password ?? "");
    const m = key && this.db.all("SELECT * FROM members WHERE blocked = 0 AND password_hash IS NOT NULL")
      .find((x) => x.id === key || slug(x.name) === key);
    if (!m || !verifyPassword(raw, m.password_hash)) throw new OfficeError(401, "Tên hoặc mật khẩu không đúng");
    return this.openSession(m.id);
  }

  /** Đặt hoặc đổi mật khẩu cho chính mình. */
  setPassword(memberId, { currentPassword = "", newPassword }) {
    const m = this.#member(memberId);
    const next = checkPassword(newPassword);
    if (m.password_hash && !verifyPassword(currentPassword, m.password_hash)) throw new OfficeError(401, "Mật khẩu hiện tại không đúng");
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
    if (!m.guest || m.admin) throw new OfficeError(403, "Chỉ tài khoản tạo trên web mới tự xoá được");
    this.#deleteMember(m);
  }

  /** Quản trị xoá tài khoản của thành viên thường (khi quên mật khẩu hoặc nghỉ việc). */
  adminDeleteMember(adminId, targetId) {
    if (!this.#member(adminId).admin) throw new OfficeError(403, "Chỉ quản trị xoá được tài khoản");
    const m = this.#member(targetId);
    if (m.admin) throw new OfficeError(400, "Không xoá được quản trị");
    this.#deleteMember(m);
  }

  /** Quản trị đặt lại mật khẩu cho thành viên quên mật khẩu và cấp link vào lại một lần. */
  adminResetPassword(adminId, targetId) {
    if (!this.#member(adminId).admin) throw new OfficeError(403, "Chỉ quản trị đặt lại được mật khẩu");
    const m = this.#member(targetId);
    if (m.admin && targetId !== adminId) throw new OfficeError(400, "Không đặt lại được mật khẩu của quản trị khác");
    this.db.run("UPDATE members SET password_hash = NULL WHERE id = ?", targetId);
    this.db.run("DELETE FROM sessions WHERE member_id = ?", targetId);
    this.emit("sessions");
    const code = this.newCode(targetId);
    this.#changed();
    return { code };
  }

  #deleteMember(m) {
    this.db.run("DELETE FROM sessions WHERE member_id = ?", m.id);
    for (const { id: roomId } of this.db.all("SELECT id FROM rooms WHERE created_by = ? AND deleted_at IS NULL", m.id)) {
      this.#softDeleteRoom(roomId, m.id);
    }
    for (const { room_id: roomId } of this.db.all("SELECT room_id FROM room_members WHERE member_id = ?", m.id)) {
      this.#say(roomId, "system", null, `${m.name} đã rời Deskby.`);
    }
    this.db.run("DELETE FROM room_members WHERE member_id = ?", m.id);
    this.db.run("DELETE FROM reads WHERE member_id = ?", m.id);
    this.db.run("DELETE FROM knowledge WHERE member_id = ?", m.id);
    this.db.run("DELETE FROM asks WHERE member_id = ?", m.id);
    this.db.run("UPDATE jobs SET status = 'dismissed', finished = ? WHERE (owner_id = ? OR requester_id = ?) AND status IN ('queued','asking','owner','dead','web','running')", this.now(), m.id, m.id);
    this.db.run("DELETE FROM members WHERE id = ?", m.id);
    this.stations.get(m.id)?.close?.();
    this.emit("sessions");
    this.#changed();
  }

  openSession(memberId) {
    this.#member(memberId);
    const token = secret("phien");
    this.db.run("INSERT INTO sessions (hash, member_id, created, seen) VALUES (?, ?, ?, ?)", hash(token), memberId, this.now(), this.now());
    return token;
  }

  memberBySession(token) {
    const row = token && this.db.get("SELECT s.*, m.blocked FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.hash = ?", hash(token));
    if (!row || row.blocked) return null;
    const seen = row.seen ?? row.created;
    if (this.now() - seen > SESSION_IDLE) {
      this.db.run("DELETE FROM sessions WHERE hash = ?", row.hash);
      return null;
    }
    if (this.now() - seen > 36e5) this.db.run("UPDATE sessions SET seen = ? WHERE hash = ?", this.now(), row.hash);
    return this.#member(row.member_id);
  }

  /** Đăng xuất mọi nơi khác, và đổi mã riêng để link riêng cũ thôi dùng được. */
  endOtherSessions(memberId, token) {
    const { changes } = this.db.run("DELETE FROM sessions WHERE member_id = ? AND hash <> ?", memberId, hash(String(token)));
    this.db.run("UPDATE members SET code_hash = NULL WHERE id = ?", memberId);
    this.emit("sessions");
    return changes;
  }

  /** Quản trị chặn một người khỏi cả Office: mất phiên, agent ngắt, không vào lại được bằng mã cũ. */
  setBlocked(adminId, memberId, blocked) {
    if (!this.#member(adminId).admin) throw new OfficeError(403, "Chỉ quản trị chặn được người");
    const m = this.#member(memberId);
    if (m.admin) throw new OfficeError(400, "Không chặn được quản trị");
    this.db.run("UPDATE members SET blocked = ? WHERE id = ?", blocked ? 1 : 0, memberId);
    if (blocked) {
      this.db.run("DELETE FROM sessions WHERE member_id = ?", memberId);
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
    const clean = this.#freeName(name, memberId);
    if (clean === m.name) return { name: clean };
    this.db.run("UPDATE members SET name = ? WHERE id = ?", clean, memberId);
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

  /** `once`: link dùng đúng một lần. */
  createInvite(memberId, roomId, { once = false } = {}) {
    this.#inviter(memberId, roomId);
    const token = secret("moi");
    this.db.run("INSERT INTO invites (hash, room_id, created_by, expires, max_uses) VALUES (?, ?, ?, ?, ?)", hash(token), roomId, memberId, this.now() + INVITE_DAYS * 864e5, once ? 1 : INVITE_USES);
    return token;
  }

  revokeInvites(memberId, roomId) {
    this.#inviter(memberId, roomId);
    this.db.run("DELETE FROM invites WHERE room_id = ?", roomId);
  }

  lookInvite(token) {
    const row = this.db.get("SELECT i.*, r.name AS room, m.name AS by_name FROM invites i JOIN rooms r ON r.id = i.room_id JOIN members m ON m.id = i.created_by WHERE i.hash = ? AND r.closed = 0 AND r.deleted_at IS NULL", hash(String(token ?? "")));
    if (!row || row.expires < this.now() || row.uses >= row.max_uses) throw new OfficeError(410, "Link mời đã hết hạn hoặc bị huỷ. Xin người mời link mới nhé.");
    return { roomId: row.room_id, room: row.room, by: row.by_name, assistant: !!this.assistant };
  }

  /** Người đã đăng nhập thì vào phòng luôn; người mới chỉ cần khai tên. Trả về phiên mới nếu là người mới. */
  joinInvite(token, member, name) {
    const invite = this.lookInvite(token);
    let session;
    if (!member) {
      member = this.#newGuest(this.#freeName(name));
      session = this.openSession(member.id);
    }
    if (this.#enter(invite.roomId, member, `bằng link mời của ${invite.by}`)) this.db.run("UPDATE invites SET uses = uses + 1 WHERE hash = ?", hash(token));
    return { roomId: invite.roomId, token: session };
  }

  /** Tên sạch và chưa ai dùng, để không ai đóng giả được người khác. */
  #freeName(name, exceptId = null) {
    const clean = String(name ?? "").replace(/[\p{C}\p{Z}]+/gu, " ").trim().slice(0, 60);
    if (slug(clean).length < 2) throw new OfficeError(400, "Bạn điền tên giúp nhé");
    if (this.db.all("SELECT id, name FROM members").some((m) => m.id !== exceptId && slug(m.name) === slug(clean))) throw new OfficeError(409, "Đã có người tên này. Nếu là bạn thì mở link riêng của bạn, còn không thì thêm chữ để phân biệt.");
    return clean;
  }

  #newGuest(name, passwordHash = null) {
    const base = slug(name).slice(0, 28);
    let id = base;
    for (let n = 2; this.db.get("SELECT 1 FROM members WHERE id = ?", id); n++) id = `${base}_${n}`;
    this.db.run("INSERT INTO members (id, name, guest, password_hash) VALUES (?, ?, 1, ?)", id, name, passwordHash);
    return this.#member(id);
  }

  #isWebOnly(member) {
    return !!(member?.guest && member.password_hash && !member.station_hash);
  }

  #enter(roomId, member, how) {
    if (!this.db.run("INSERT OR IGNORE INTO room_members (room_id, member_id) VALUES (?, ?)", roomId, member.id).changes) return false;
    const withAssistant = !!this.assistant && !this.#isWebOnly(member);
    if (withAssistant) this.db.run("UPDATE room_members SET agent_joined = 1 WHERE room_id = ? AND member_id = ?", roomId, member.id);
    this.#changed();
    this.#say(roomId, "system", null, `${member.name}${withAssistant ? " và trợ lí" : ""} đã vào phòng ${how}.`);
    return true;
  }

  // ---- Tìm phòng và xin vào ----

  #listed = (room, network) => !room.closed && !room.deleted_at && (room.visibility === "public" || (room.visibility === "lan" && !!network && room.network === network));

  /** Các phòng người này thấy được mà chưa ở trong. `member` trống là người chưa có tài khoản. */
  directory(member, network) {
    return this.db.all(`SELECT r.*, m.name AS by_name, (SELECT COUNT(*) FROM room_members WHERE room_id = r.id) AS people
      FROM rooms r JOIN members m ON m.id = r.created_by WHERE r.closed = 0 AND r.deleted_at IS NULL AND r.visibility <> 'hidden' ORDER BY r.visibility = 'public', r.id DESC`)
      .filter((r) => this.#listed(r, network) && !(member && this.canSee(member.id, r.id)))
      .slice(0, 100)
      .map((r) => ({ id: r.id, name: r.name, by: r.by_name, people: r.people, near: r.visibility === "lan",
        asked: !!member && !!this.db.get("SELECT 1 FROM asks WHERE room_id = ? AND member_id = ? AND status = 'wait' AND created > ?", r.id, member.id, this.now() - ASK_DAYS * 864e5) }));
  }

  /** Xin vào phòng. Người chưa có tài khoản nhận một mã riêng để hỏi kết quả; chỉ khi được duyệt mới thành thành viên. */
  ask({ roomId, member = null, name, note = "", network = null, ip = null }) {
    const room = this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NULL", roomId);
    // Phòng ẩn trả lời giống hệt phòng không có, để không dò ra được.
    if (!room || !this.#listed(room, network) || (member && this.canSee(member.id, roomId))) throw new OfficeError(404, "Không có phòng này");
    const since = this.now() - ASK_DAYS * 864e5;
    if (member && this.db.get("SELECT 1 FROM asks WHERE room_id = ? AND member_id = ? AND status = 'wait' AND created > ?", roomId, member.id, since)) return {};
    // Cả công ty có thể chung một địa chỉ mạng, nên xét cả tên chứ không chỉ địa chỉ.
    const refused = this.db.all("SELECT member_id, name, ip FROM asks WHERE room_id = ? AND status = 'no' AND decided > ?", roomId, this.now() - REFUSED_FOR)
      .some((a) => (member ? a.member_id === member.id : a.ip === ip && slug(a.name) === slug(String(name ?? ""))));
    if (refused) throw new OfficeError(403, "Chủ phòng chưa đồng ý. Hãy nhắn trực tiếp cho họ, hoặc thử lại vào ngày mai.");
    if (this.db.get("SELECT COUNT(*) AS n FROM asks WHERE room_id = ? AND status = 'wait' AND created > ?", roomId, since).n >= ASKS_PER_ROOM) throw new OfficeError(429, "Phòng này đang có quá nhiều người chờ duyệt, thử lại sau nhé");
    const clean = member ? member.name : this.#freeName(name);
    const token = member ? null : secret("xin");
    this.db.run("INSERT INTO asks (room_id, member_id, name, note, hash, ip, near, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      roomId, member?.id ?? null, clean, String(note ?? "").trim().slice(0, 200), token && hash(token), ip, network && network === room.network ? 1 : 0, this.now());
    this.#notify(room.created_by, roomId, `${clean} xin vào phòng "${room.name}".`);
    this.#changed();
    return token ? { token } : {};
  }

  /** Người xin hỏi kết quả bằng mã riêng. Được duyệt thì nhận phiên; mã chỉ đổi được phiên trong 10 phút kể từ lần đầu. */
  askStatus(token) {
    const ask = this.db.get("SELECT a.*, r.name AS room FROM asks a JOIN rooms r ON r.id = a.room_id WHERE a.hash = ? AND r.deleted_at IS NULL", hash(String(token ?? "")));
    if (!ask || this.now() - ask.created > ASK_DAYS * 864e5 || (ask.claimed && this.now() - ask.claimed > CLAIM_MS)) throw new OfficeError(410, "Lời xin này đã hết hạn");
    if (ask.status !== "yes") return { status: ask.status, room: ask.room };
    if (!ask.claimed) this.db.run("UPDATE asks SET claimed = ? WHERE id = ?", this.now(), ask.id);
    return { status: "yes", room: ask.room, roomId: ask.room_id, token: this.openSession(ask.member_id) };
  }

  decideAsk(memberId, askId, accept) {
    const ask = this.db.get("SELECT * FROM asks WHERE id = ?", askId);
    if (!ask || !this.canSee(memberId, ask.room_id)) throw new OfficeError(404, "Không có lời xin này");
    this.#creator(memberId, ask.room_id);
    if (ask.status !== "wait") throw new OfficeError(409, "Lời xin này đã được trả lời");
    let id = ask.member_id;
    if (accept) {
      const taken = !id && this.db.all("SELECT name FROM members").some((m) => slug(m.name) === slug(ask.name));
      const member = id ? this.#member(id) : this.#newGuest(taken ? `${ask.name} (${askId})` : ask.name);
      id = member.id;
      this.#enter(ask.room_id, member, `do ${this.#member(memberId).name} duyệt`);
    }
    this.db.run("UPDATE asks SET status = ?, member_id = ?, decided = ? WHERE id = ?", accept ? "yes" : "no", id, this.now(), askId);
    this.#changed();
  }

  /** hidden: chỉ vào bằng link; lan: người cùng mạng với chủ phòng nhìn thấy; public: ai mở Office cũng thấy. Thấy rồi vẫn phải được duyệt. */
  setVisibility(memberId, roomId, visibility, network = null) {
    const room = this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NULL", roomId);
    // Quản trị không vào được phòng của người khác, nhưng gỡ được một phòng công khai xấu khỏi danh sách.
    if (!(room && visibility === "hidden" && room.visibility === "public" && this.#member(memberId).admin)) this.#creator(memberId, roomId);
    if (!VISIBILITY.includes(visibility)) throw new OfficeError(400, "Không hiểu lựa chọn này");
    if (visibility === "lan" && !network) throw new OfficeError(400, "Chưa xác định được mạng bạn đang dùng, nên chưa mở cho người cùng mạng được");
    if (visibility === "public" && room.visibility !== "public" && this.db.get("SELECT COUNT(*) AS n FROM rooms WHERE created_by = ? AND closed = 0 AND deleted_at IS NULL AND visibility = 'public'", room.created_by).n >= PUBLIC_ROOMS) throw new OfficeError(429, `Mỗi người mở tối đa ${PUBLIC_ROOMS} phòng công khai`);
    this.db.run("UPDATE rooms SET visibility = ?, network = ? WHERE id = ?", visibility, visibility === "lan" ? network : null, roomId);
    this.#changed();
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
    if (!Number.isInteger(limit) || limit < 0 || limit > 1000) throw new OfficeError(400, "Số lượt mỗi ngày phải từ 0 đến 1000");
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
    if (!file || !body) throw new OfficeError(400, "Tài liệu trống");
    if (!/\.(md|txt|csv|json)$/i.test(file)) throw new OfficeError(400, "Chỉ nhận file chữ: .md, .txt, .csv, .json");
    const used = this.db.get("SELECT COALESCE(SUM(LENGTH(text)), 0) AS n FROM knowledge WHERE member_id = ? AND name <> ?", memberId, file).n;
    if (used + body.length > MAX_KNOWLEDGE) throw new OfficeError(400, `Tổng tài liệu tối đa ${MAX_KNOWLEDGE / 1000} nghìn chữ cái, hãy bớt lại`);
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

  createRoom(memberId, name, memberIds = [], { visibility = "hidden", network = null } = {}) {
    if (!name?.trim()) throw new OfficeError(400, "Phòng cần có tên");
    const ids = new Set([memberId, ...memberIds]);
    for (const id of ids) this.#reachable(memberId, id);
    if (this.db.get("SELECT COUNT(*) AS n FROM rooms WHERE created_by = ? AND created > ?", memberId, this.now() - 864e5).n >= ROOMS_PER_DAY) throw new OfficeError(429, "Bạn tạo nhiều phòng quá, mai tạo tiếp nhé");
    const roomId = this.db.insert("INSERT INTO rooms (name, created_by, created) VALUES (?, ?, ?)", name.trim().slice(0, 120), memberId, this.now());
    for (const id of ids) this.db.run("INSERT INTO room_members (room_id, member_id) VALUES (?, ?)", roomId, id);
    // Không rõ mạng của chủ phòng thì để ẩn, còn hơn báo lỗi khi phòng đã tạo.
    if (visibility === "public" || (visibility === "lan" && network)) this.setVisibility(memberId, roomId, visibility, network);
    this.#changed(roomId);
    return roomId;
  }

  /** Khách chỉ kéo được người đang chung phòng với mình, không dò hay làm phiền người lạ. */
  #reachable(memberId, id) {
    const m = this.#member(id);
    if (id !== memberId && this.#member(memberId).guest && !this.db.get("SELECT 1 FROM room_members a JOIN room_members b ON b.room_id = a.room_id WHERE a.member_id = ? AND b.member_id = ?", memberId, id)) throw new OfficeError(404, "Không có người này");
    if (m.blocked) throw new OfficeError(400, `${m.name} đang bị chặn`);
    return m;
  }

  invite(memberId, roomId, newId) {
    this.#inviter(memberId, roomId);
    const m = this.#reachable(memberId, newId);
    if (this.db.run("INSERT OR IGNORE INTO room_members (room_id, member_id) VALUES (?, ?)", roomId, newId).changes) {
      this.#say(roomId, "system", null, `${this.#member(memberId).name} đã mời ${m.name} vào phòng.`);
    }
  }

  /** Người tạo phòng cho phép ai được mời thêm người. */
  setCanInvite(memberId, roomId, targetId, allowed) {
    this.#creator(memberId, roomId);
    if (!this.db.run("UPDATE room_members SET can_invite = ? WHERE room_id = ? AND member_id = ? AND can_invite <> ?", allowed ? 1 : 0, roomId, targetId, allowed ? 1 : 0).changes) return;
    this.#say(roomId, "system", null, `${this.#member(targetId).name} ${allowed ? "được mời thêm người vào phòng" : "không còn quyền mời người"}.`);
  }

  /** Tự rời phòng, hoặc người tạo phòng đưa ai đó ra. */
  removeMember(memberId, roomId, targetId) {
    const room = this.#room(memberId, roomId);
    if (targetId === room.created_by) throw new OfficeError(400, "Người tạo phòng không rời được, hãy đóng phòng");
    if (targetId !== memberId) this.#creator(memberId, roomId);
    if (!this.db.run("DELETE FROM room_members WHERE room_id = ? AND member_id = ?", roomId, targetId).changes) throw new OfficeError(404, "Người này không ở trong phòng");
    for (const job of this.db.all("SELECT * FROM jobs WHERE room_id = ? AND owner_id = ? AND status IN ('queued','asking','owner','dead')", roomId, targetId)) this.#setStatus(job, "dismissed");
    const name = this.#member(targetId).name;
    this.#say(roomId, "system", null, targetId === memberId ? `${name} đã rời phòng.` : `${this.#member(memberId).name} đã đưa ${name} ra khỏi phòng.`);
    this.#changed(); // Người vừa ra không còn nhận tin của phòng, báo riêng để danh sách phòng tự cập nhật.
  }

  renameRoom(memberId, roomId, name) {
    this.#creator(memberId, roomId);
    const clean = String(name ?? "").trim().slice(0, 120);
    if (!clean) throw new OfficeError(400, "Phòng cần có tên");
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
    if (!Number.isInteger(id)) throw new OfficeError(400, "Thiếu mã tin");
    const { changes } = this.db.run("INSERT INTO reads VALUES (?, ?, ?) ON CONFLICT (room_id, member_id) DO UPDATE SET last_id = excluded.last_id WHERE excluded.last_id > reads.last_id", roomId, memberId, id);
    if (changes) this.emit("read", memberId);
  }

  /** Chỉ chính chủ mới cho agent của mình vào hoặc ra. */
  setAgentJoined(memberId, roomId, joined) {
    this.#room(memberId, roomId, true);
    if (joined && this.#isWebOnly(this.#member(memberId))) throw new OfficeError(403, "Tài khoản web không có agent cá nhân, hãy cài app Deskby Desktop");
    if (!this.db.run("UPDATE room_members SET agent_joined = ? WHERE room_id = ? AND member_id = ? AND agent_joined <> ?", joined ? 1 : 0, roomId, memberId, joined ? 1 : 0).changes) return;
    this.#say(roomId, "system", null, `Agent của ${this.#member(memberId).name} đã ${joined ? "vào" : "rời"} phòng.`);
  }

  setClosed(memberId, roomId, closed) {
    this.#creator(memberId, roomId);
    this.db.run("UPDATE rooms SET closed = ? WHERE id = ?", closed ? 1 : 0, roomId);
    this.#say(roomId, "system", null, `${this.#member(memberId).name} đã ${closed ? "đóng" : "mở lại"} phòng.`);
  }

  /** Xoá mềm phòng: ẩn ngay khỏi giao diện, giữ trong DB 7 ngày để chủ server khôi phục nếu xoá nhầm. */
  deleteRoom(memberId, roomId) {
    const me = this.#member(memberId);
    const room = this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NULL", roomId);
    if (!room) throw new OfficeError(404, "Không có phòng này");
    if (!me.admin && !(room.created_by === memberId && this.canSee(memberId, roomId))) throw new OfficeError(403, "Chỉ quản trị hoặc người tạo phòng xoá được phòng");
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
    if (!room) throw new OfficeError(404, "Không có phòng đã xoá này");
    this.db.run("UPDATE rooms SET deleted_at = NULL, deleted_by = NULL, stale_warned_at = NULL, closed = 0 WHERE id = ?", roomId);
    this.#changed();
    return { id: room.id, name: room.name };
  }

  /**
   * Quét định kỳ:
   * 1) Xoá vĩnh viễn phòng đã xoá mềm quá 7 ngày.
   * 2) Phòng 30 ngày không có tin nhắn mới -> gửi tin báo tự động; 7 ngày sau không ai phản hồi -> xoá mềm.
   */
  sweepRooms() {
    const now = this.now();
    const purgeMs = this.purgeDays * 864e5;
    const staleMs = this.staleDays * 864e5;
    const graceMs = this.staleGraceDays * 864e5;
    let purged = 0;
    let warned = 0;
    let softDeleted = 0;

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
      purged += 1;
    }

    for (const room of this.db.all("SELECT * FROM rooms WHERE deleted_at IS NULL")) {
      const last = this.db.get("SELECT MAX(created) AS t FROM messages WHERE room_id = ? AND role <> 'system'", room.id)?.t ?? room.created;
      if (room.stale_warned_at) {
        if (last > room.stale_warned_at) {
          this.db.run("UPDATE rooms SET stale_warned_at = NULL WHERE id = ?", room.id);
        } else if (now - room.stale_warned_at >= graceMs) {
          this.#softDeleteRoom(room.id, "system");
          softDeleted += 1;
        }
      } else if (now - last >= staleMs) {
        this.#say(room.id, "system", null, "Phòng này đã 30 ngày không có tin nhắn mới. Nếu có bất kỳ ai phản hồi trong 7 ngày tới thì phòng sẽ được giữ lại; nếu không, phòng sẽ tự động bị xoá.");
        this.db.run("UPDATE rooms SET stale_warned_at = ? WHERE id = ?", now, room.id);
        warned += 1;
      }
    }
    if (softDeleted) this.#changed();
    return { purged, warned, softDeleted };
  }

  /** Lưu ảnh đính kèm cho phòng (kiểm tra magic bytes thật, tối đa 5 MB). */
  saveAttachment(memberId, roomId, { data = "", name = "image" } = {}) {
    this.#room(memberId, roomId, true);
    const raw = String(data ?? "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!raw) throw new OfficeError(400, "Ảnh trống");
    const buf = Buffer.from(raw, "base64");
    if (!buf.length || buf.length > MAX_IMAGE_BYTES) throw new OfficeError(400, "Ảnh tối đa 5 MB");
    const kind = detectImage(buf);
    if (!kind) throw new OfficeError(400, "Chỉ hỗ trợ ảnh PNG, JPG, WEBP hoặc GIF");
    const id = secret("anh");
    const cleanName = String(name ?? "image").split(/[\\/]/).at(-1).trim().slice(0, 80) || `image${kind.ext}`;
    if (this.uploadDir) {
      const dir = join(this.uploadDir, String(roomId));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${id}${kind.ext}`), buf);
    } else {
      this.memFiles.set(`${roomId}/${id}`, { buf, mime: kind.mime });
    }
    return { id, mime: kind.mime, size: buf.length, name: cleanName };
  }

  readAttachment(memberId, roomId, fileId) {
    this.#room(memberId, roomId);
    if (!/^anh_[\w-]+$/.test(String(fileId ?? ""))) throw new OfficeError(404, "Không có file này");
    if (!this.uploadDir) {
      const hit = this.memFiles.get(`${roomId}/${fileId}`);
      if (!hit) throw new OfficeError(404, "Không có file này");
      return { buffer: hit.buf, mime: hit.mime };
    }
    for (const [ext, mime] of [[".png", "image/png"], [".jpg", "image/jpeg"], [".webp", "image/webp"], [".gif", "image/gif"]]) {
      try { return { buffer: readFileSync(join(this.uploadDir, String(roomId), `${fileId}${ext}`)), mime }; } catch { /* thử đuôi tiếp */ }
    }
    throw new OfficeError(404, "Không có file này");
  }

  /** Ghim hoặc bỏ ghim một tin nhắn trong phòng. */
  pinMessage(memberId, roomId, messageId, pinned = true) {
    this.#room(memberId, roomId);
    const msg = this.db.get("SELECT id, role, pinned FROM messages WHERE id = ? AND room_id = ?", messageId, roomId);
    if (!msg || msg.role === "system") throw new OfficeError(404, "Không có tin nhắn này");
    const next = pinned ? 1 : 0;
    if (msg.pinned === next) return;
    this.db.run("UPDATE messages SET pinned = ?, pinned_by = ?, pinned_at = ? WHERE id = ?", next, next ? memberId : null, next ? this.now() : null, messageId);
    this.#say(roomId, "system", null, `${this.#member(memberId).name} đã ${next ? "ghim" : "bỏ ghim"} một tin nhắn.`);
  }

  /** Tìm kiếm tin nhắn trong toàn bộ lịch sử phòng. */
  searchMessages(memberId, roomId, query) {
    this.#room(memberId, roomId);
    const q = String(query ?? "").trim().slice(0, 120);
    if (!q) return [];
    const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    return this.db.all(`SELECT m.id, m.role, m.member_id, m.text, m.created, COALESCE(p.name, 'Người đã rời') AS name
      FROM messages m LEFT JOIN members p ON p.id = m.member_id
      WHERE m.room_id = ? AND m.role <> 'system' AND LOWER(m.text) LIKE LOWER(?) ESCAPE '\\'
      ORDER BY m.id DESC LIMIT 40`, roomId, like);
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
    if (!body && !files.length) throw new OfficeError(400, "Tin trống");
    if (body.length > MAX_TEXT) throw new OfficeError(400, `Tin dài quá ${MAX_TEXT} chữ`);
    if (this.db.get("SELECT COUNT(*) AS n FROM messages WHERE member_id = ? AND role = 'human' AND created > ?", memberId, this.now() - 60000).n >= MESSAGES_PER_MINUTE) throw new OfficeError(429, "Bạn gửi nhanh quá, chờ một phút nhé");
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
      if (pick.target) this.#createJob(room.id, message, pick.target, message.member_id, 0, pick.needsOwner);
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
    const history = this.db.all("SELECT m.role, m.text, COALESCE(p.name, 'Người đã rời') AS name FROM messages m LEFT JOIN members p ON p.id = m.member_id WHERE m.room_id = ? AND m.role <> 'system' ORDER BY m.id DESC LIMIT ?", job.room_id, HISTORY)
      .reverse().map((m) => ({ from: m.role === "agent" ? `Agent của ${m.name}` : m.name, text: m.text }));
    const others = this.db.all("SELECT m.id, m.name, m.skills FROM room_members r JOIN members m ON m.id = r.member_id WHERE r.room_id = ? AND r.agent_joined = 1 AND m.id <> ?", job.room_id, job.owner_id);
    return {
      id: job.id, run, text: job.text, instruction: job.instruction, build: !!job.build, room: this.db.get("SELECT name FROM rooms WHERE id = ?", job.room_id).name,
      owner: this.#member(job.owner_id).name, requester: this.#member(job.requester_id).name, history, others,
    };
  }

  /** Kết quả từ trạm: answer | ask | owner | error. Kết quả của lượt cũ bị bỏ qua. */
  result(memberId, jobId, run, r) {
    const job = this.db.get("SELECT * FROM jobs WHERE id = ? AND owner_id = ?", jobId, memberId);
    if (!job) throw new OfficeError(404, "Không có việc này");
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
    else if (r.kind === "ask") {
      this.#setStatus(job, "asking");
      this.#say(job.room_id, "agent", job.owner_id, r.text, job.id);
    } else this.#toOwner(job, r.situation || "Agent không chắc nên hỏi bạn.", r.suggestion || null, !!r.plan && !!r.suggestion);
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
    if (!job) throw new OfficeError(404, "Không có việc này");
    if (!["owner", "dead"].includes(job.status)) throw new OfficeError(409, "Việc này không còn chờ bạn quyết");
    const body = String(text).trim();
    if (["reply", "instruct"].includes(action) && !body) throw new OfficeError(400, "Bạn chưa viết nội dung");
    if (action === "approve") {
      if (!job.suggestion) throw new OfficeError(400, "Việc này không có đề xuất để duyệt");
      if (job.plan) throw new OfficeError(400, "Đây là đề xuất sửa mã, mở phòng trong app Deskby để cho agent làm");
      this.#setStatus(job, "done");
      this.#say(job.room_id, "agent", memberId, job.suggestion, job.id);
    } else if (action === "reply") {
      this.#setStatus(job, "done");
      this.#say(job.room_id, "human", memberId, body, job.id);
    } else if (action === "build") {
      if (!job.plan) throw new OfficeError(400, "Việc này không có cách sửa để làm");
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
    } else throw new OfficeError(400, "Không hiểu lựa chọn này");
  }

  // ---- Dữ liệu cho màn hình ----

  view(memberId) {
    const me = this.#member(memberId);
    const rooms = this.db.all(`SELECT r.*, (SELECT MAX(id) FROM messages WHERE room_id = r.id) AS last_id,
      (SELECT id FROM messages WHERE room_id = r.id AND role <> 'system' ORDER BY id DESC LIMIT 1) AS talk_id,
      (SELECT COUNT(*) FROM messages WHERE room_id = r.id AND role <> 'system' AND member_id <> x.member_id AND id > COALESCE(d.last_id, 0)) AS unread
      FROM rooms r JOIN room_members x ON x.room_id = r.id LEFT JOIN reads d ON d.room_id = r.id AND d.member_id = x.member_id WHERE x.member_id = ? AND r.deleted_at IS NULL ORDER BY r.closed, last_id DESC`, memberId);
    const inbox = this.db.all(`SELECT j.id, j.room_id, j.text, j.status, j.situation, j.suggestion, j.plan, j.reason, j.created, r.name AS room, COALESCE(p.name, 'Người đã rời') AS requester
      FROM jobs j JOIN rooms r ON r.id = j.room_id LEFT JOIN members p ON p.id = j.requester_id WHERE j.owner_id = ? AND r.deleted_at IS NULL AND j.status IN ('owner','dead') ORDER BY j.id DESC`, memberId);
    const talk = (id) => (id ? this.db.get("SELECT m.id, m.role, m.member_id AS memberId, m.text, m.created, COALESCE(p.name, 'Người đã rời') AS name FROM messages m LEFT JOIN members p ON p.id = m.member_id WHERE m.id = ?", id) : null);
    // Người vào bằng link chỉ thấy những người chung phòng với mình.
    const people = me.guest
      ? this.db.all("SELECT DISTINCT m.* FROM members m JOIN room_members a ON a.member_id = m.id JOIN room_members b ON b.room_id = a.room_id JOIN rooms r ON r.id = a.room_id WHERE b.member_id = ? AND r.deleted_at IS NULL ORDER BY m.name", memberId)
      : this.db.all("SELECT * FROM members ORDER BY name");
    const today = new Date(this.now()).setHours(0, 0, 0, 0);
    const count = (status) => this.db.get("SELECT COUNT(*) AS n FROM jobs WHERE owner_id = ? AND status = ? AND created >= ?", memberId, status, today).n;
    return {
      me: { id: me.id, name: me.name, admin: !!me.admin, guest: !!me.guest, webOnly: this.#isWebOnly(me), hasCode: !!me.code_hash, hasPassword: !!me.password_hash, skills: me.skills, enabled: !!me.enabled, dailyLimit: me.daily_limit, slackId: me.slack_id, engine: me.engine, sessions: this.db.get("SELECT COUNT(*) AS n FROM sessions WHERE member_id = ?", me.id).n,
        runsToday: this.#runsToday(me.id), agent: this.agentStatus(me), doneToday: count("done"), waiting: inbox.length,
        knowledge: this.db.all("SELECT name, LENGTH(text) AS size, updated FROM knowledge WHERE member_id = ? ORDER BY name", memberId) },
      members: people.map((m) => ({ id: m.id, name: m.name, guest: !!m.guest, webOnly: this.#isWebOnly(m), online: this.isOnline(m.id), skills: m.skills, engine: m.engine, agent: this.agentStatus(m) })),
      rooms: rooms.map((r) => ({ id: r.id, name: r.name, closed: !!r.closed, unread: r.unread, created: r.created, lastId: r.last_id, last: talk(r.talk_id) })),
      inbox,
      asks: this.db.all(`SELECT a.id, a.room_id, a.name, a.note, a.near, a.created, r.name AS room FROM asks a JOIN rooms r ON r.id = a.room_id
        WHERE r.created_by = ? AND r.closed = 0 AND r.deleted_at IS NULL AND a.status = 'wait' AND a.created > ? ORDER BY a.id`, memberId, this.now() - ASK_DAYS * 864e5),
      notices: this.db.all("SELECT id, room_id, text, status, created FROM notices WHERE member_id = ? ORDER BY id DESC LIMIT 20", memberId),
      coordinator: !!this.coordinator,
      assistant: !!this.assistant,
      url: this.publicUrl, // App của mọi người tự chuyển theo địa chỉ này.
    };
  }

  viewRoom(memberId, roomId) {
    const room = this.#room(memberId, roomId);
    const formatMsg = (m) => ({
      id: m.id, role: m.role, member_id: m.member_id, text: m.text, job_id: m.job_id, created: m.created, name: m.name,
      pinned: !!m.pinned, attachments: m.attachments ? JSON.parse(m.attachments) : [],
    });
    return {
      id: room.id, name: room.name, closed: !!room.closed, createdBy: room.created_by, visibility: room.visibility,
      readId: this.db.get("SELECT last_id FROM reads WHERE room_id = ? AND member_id = ?", roomId, memberId)?.last_id ?? 0,
      members: this.db.all("SELECT member_id AS id, agent_joined, can_invite, only_called FROM room_members WHERE room_id = ?", roomId)
        .map((m) => ({ id: m.id, agentJoined: !!m.agent_joined, onlyCalled: !!m.only_called, canInvite: !!m.can_invite || m.id === room.created_by })),
      messages: this.db.all("SELECT * FROM (SELECT m.id, m.role, m.member_id, m.text, m.job_id, m.created, m.pinned, m.attachments, COALESCE(p.name, 'Người đã rời') AS name FROM messages m LEFT JOIN members p ON p.id = m.member_id WHERE m.room_id = ? ORDER BY m.id DESC LIMIT 300) ORDER BY id", roomId).map(formatMsg),
      pinned: this.db.all("SELECT m.id, m.role, m.member_id, m.text, m.job_id, m.created, m.pinned, m.attachments, COALESCE(p.name, 'Người đã rời') AS name FROM messages m LEFT JOIN members p ON p.id = m.member_id WHERE m.room_id = ? AND m.pinned = 1 ORDER BY m.pinned_at DESC, m.id DESC LIMIT 20", roomId).map(formatMsg),
      // Tình huống và đề xuất chỉ chủ thấy, vì có thể chứa thông tin riêng.
      jobs: this.db.all("SELECT id, message_id, owner_id, status, started, finished FROM jobs WHERE room_id = ? ORDER BY id DESC LIMIT 100", roomId),
    };
  }

  canSee(memberId, roomId) {
    return !roomId || !!this.db.get("SELECT 1 FROM room_members rm JOIN rooms r ON r.id = rm.room_id WHERE rm.room_id = ? AND rm.member_id = ? AND r.deleted_at IS NULL", roomId, memberId);
  }

  // ---- Phần dùng chung ----

  #member(id) {
    const m = this.db.get("SELECT * FROM members WHERE id = ?", id);
    if (!m) throw new OfficeError(404, "Không có người này");
    return m;
  }

  #room(memberId, roomId, mustBeOpen = false) {
    const room = this.canSee(memberId, roomId) && this.db.get("SELECT * FROM rooms WHERE id = ? AND deleted_at IS NULL", roomId);
    if (!room) throw new OfficeError(404, "Không có phòng này");
    if (mustBeOpen && room.closed) throw new OfficeError(409, "Phòng đã đóng");
    return room;
  }

  #creator(memberId, roomId) {
    const room = this.#room(memberId, roomId);
    if (room.created_by !== memberId) throw new OfficeError(403, "Chỉ người tạo phòng làm được việc này");
    return room;
  }

  #inviter(memberId, roomId) {
    const room = this.#room(memberId, roomId, true);
    if (room.created_by !== memberId && !this.db.get("SELECT 1 FROM room_members WHERE room_id = ? AND member_id = ? AND can_invite = 1", roomId, memberId)) {
      throw new OfficeError(403, `Bạn chưa có quyền mời. Nhờ ${this.#member(room.created_by).name} mời hoặc cấp quyền nhé`);
    }
    return room;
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
