import { language, setLanguage, tr, trText } from "./chu.js";

const app = document.getElementById("app");
const dialog = document.getElementById("dialog");
const toastBox = document.getElementById("toast");

// Phiên web dùng HttpOnly cookie; sessionStorage chỉ giữ token riêng khi chạy chế độ demo nhiều thẻ.
let token = sessionStorage.getItem("office-token");
let state = null;
let room = null;
let page = "inbox"; // "inbox", "agent" hoặc số phòng
let showPanel = window.innerWidth >= 1280;
let showSearch = false;
let searchQuery = "";
let searchResults = [];
let stream = null;
let offline = false;
let moreOpen = false;
let loginTab = "register"; // "register" | "login"
let wrongPass = 0;
let known = null; // Tin và việc đã biết, để chỉ báo cái mới.
let roomFilter = "";
const drafts = new Map();
const draftFiles = new Map(); // roomId -> [{ id, mime, name, preview }]
const openJobs = new Set(); // Thẻ confirm đang mở ô nhập tay.
const seen = new Map(JSON.parse(localStorage.getItem("office-seen") ?? "[]"));
const toneCls = (key = "") => { let n = 0; for (const c of String(key)) n = (n * 31 + c.charCodeAt(0)) % 997; return `tone-${n % 8}`; };

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked" || k === "disabled") el[k] = v;
    else el.setAttribute(k === "cls" ? "class" : k, v === true ? "" : v);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** Màn hình đang hiện, để vẽ lại ngay khi đổi tiếng mà không mất phiên. */
let redraw = () => {};
const languageButton = (cls = "plain") => h("button", { cls, type: "button", lang: language() === "vi" ? "en" : "vi", onclick: () => { const menu = document.querySelector(".shell:not(.open)"); setLanguage(language() === "vi" ? "en" : "vi"); redraw(); if (menu) document.querySelector(".shell").classList.remove("open"); } }, language() === "vi" ? "English" : "Tiếng Việt");

let toastTimer;
function toast(text) {
  toastBox.textContent = text;
  toastBox.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastBox.hidden = true; }, 5000);
}

let around = [];
let pendingAskTimer;
/** Khi đang có lời xin chờ duyệt, kiểm tra thêm mỗi 4 giây phòng trường hợp tunnel giữ luồng SSE. */
function syncPendingPoll() {
  clearInterval(pendingAskTimer);
  pendingAskTimer = null;
  if (!state || !around.some((r) => r.asked)) return;
  pendingAskTimer = setInterval(() => {
    if (!state || !around.some((r) => r.asked)) { clearInterval(pendingAskTimer); pendingAskTimer = null; return; }
    refresh().catch(() => {});
  }, 4000);
}
/** Phòng thấy được mà chưa ở trong, tải lại khi mở mục Chờ bạn quyết. */
const findRooms = () => (around.length ? [h("article", { cls: "card stack" }, h("h3", {}, tr`Phòng bạn có thể xin vào`), roomRows(around, () => loadAround()))] : []);
const loadAround = () => api("directory").then((d) => {
  const joined = new Set((state?.rooms ?? []).map((r) => r.id));
  const filtered = d.rooms.filter((r) => !joined.has(r.id));
  const next = JSON.stringify(filtered);
  if (next !== JSON.stringify(around)) { around = filtered; render(); }
  syncPendingPoll();
}).catch(() => {});

async function api(path, body, { silent401 = false } = {}) {
  const res = await fetch(`/api/${path}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    headers: { "x-deskby-client": "web", ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "login" && path !== "register") {
    if (!silent401) await logout(false);
    throw new Error(tr`Bạn cần đăng nhập lại`);
  }
  if (!res.ok) throw new Error(data.error ? trText(data.error) : tr`Lỗi ${res.status}`);
  return data;
}

/** Chạy một thao tác, khoá nút trong lúc chờ và báo lỗi ra màn hình. */
const act = (fn) => async (event) => {
  event?.preventDefault?.();
  const button = event?.submitter ?? (event?.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null);
  if (button) button.disabled = true;
  try { await fn(event); } catch (error) { toast(error.message); } finally { if (button) button.disabled = false; }
};

const time = (ms) => new Date(ms).toLocaleString(language() === "vi" ? "vi-VN" : "en-GB", new Date(ms).toDateString() === new Date().toDateString() ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const GROUP_MS = 5 * 60000;
const fold = (s = "") => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
const dayKey = (ms) => new Date(ms).toDateString();
function dayLabel(ms) {
  const today = new Date();
  const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const k = dayKey(ms);
  if (k === today.toDateString()) return tr`Hôm nay`;
  if (k === yest.toDateString()) return tr`Hôm qua`;
  return new Date(ms).toLocaleDateString(language() === "vi" ? "vi-VN" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
}
const clockOnly = (ms) => new Date(ms).toLocaleTimeString(language() === "vi" ? "vi-VN" : "en-GB", { hour: "2-digit", minute: "2-digit" });
const person = (id) => state?.members?.find((m) => m.id === id) ?? { id, name: id || tr`Người đã rời`, guest: false, webOnly: false, skills: "", agent: { state: "off" } };
function svgIcon(paths, size = 18) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const [tag, attrs] of paths) {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}
/** Icon robot SVG an toàn (DOM thuần, không innerHTML) để phân biệt hẳn Agent với người thật. */
const botIcon = () => svgIcon([["path", { d: "M12 8V4H8" }], ["rect", { width: "16", height: "12", x: "4", y: "8", rx: "2" }], ["path", { d: "M2 14h2" }], ["path", { d: "M20 14h2" }], ["path", { d: "M15 13v2" }], ["path", { d: "M9 13v2" }]]);
const sendIcon = () => svgIcon([["path", { d: "M12 19V5" }], ["path", { d: "m5 12 7-7 7 7" }]], 18);
const backIcon = () => svgIcon([["path", { d: "m15 18-6-6 6-6" }]], 20);
const infoIcon = () => svgIcon([["circle", { cx: "12", cy: "12", r: "10" }], ["path", { d: "M12 16v-4" }], ["path", { d: "M12 8h.01" }]], 19);
const closeIcon = () => svgIcon([["path", { d: "M18 6 6 18" }], ["path", { d: "m6 6 12 12" }]], 18);
const downIcon = () => svgIcon([["path", { d: "m6 9 6 6 6-6" }]], 19);
const homeIcon = () => svgIcon([["path", { d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" }]], 18);
const imageIcon = () => svgIcon([["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }], ["circle", { cx: "9", cy: "9", r: "2" }], ["path", { d: "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" }]], 18);
const searchIcon = () => svgIcon([["circle", { cx: "11", cy: "11", r: "8" }], ["path", { d: "m21 21-4.3-4.3" }]], 18);
const pinIcon = () => svgIcon([["path", { d: "M12 17v5" }], ["path", { d: "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" }]], 15);
/** Lí do agent nghỉ, ghép vào giữa câu; tên riêng thì giữ chữ hoa. */
const why = (reason) => { const s = trText(reason ?? ""); return /^(Claude|ChatGPT|Codex|Gemini|Google|Antigravity)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1); };
/** Tên người lấy hai chữ cuối (Văn Bình), tên phòng lấy hai chữ đầu, giống app. */
const initials = (name = "?", fromStart = false) => name.trim().split(/\s+/).slice(...(fromStart ? [0, 2] : [-2])).map((w) => w[0]).join("").toUpperCase();
const states = () => ({ ready: tr`Agent sẵn sàng`, busy: tr`Agent đang làm việc`, off: tr`Agent đang tắt`, dead: tr`Agent chết` });
const duty = (agent) => (agent.web && agent.onDuty ? tr`, Claude đang trực` : "");
const agentLine = (agent) => h("span", { cls: `state ${agent.state}` }, states()[agent.state], duty(agent), agent.state === "dead" ? `: ${why(agent.reason)}` : "", agent.until ? tr`, dậy lúc ${time(agent.until)}` : "");

// ---- Tìm phòng và xin vào ----

const seenByLabels = () => ({ lan: tr`Người cùng mạng với tôi thấy được`, public: tr`Công khai, ai cũng thấy`, hidden: tr`Ẩn, chỉ vào bằng link mời` });
const seenBy = (value, onchange) => h("label", {}, tr`Ai thấy phòng này`, h("select", { onchange }, Object.entries(seenByLabels()).map(([k, label]) => h("option", { value: k, selected: k === value }, label))), h("span", { cls: "muted" }, tr`Người xin vào luôn phải được bạn duyệt.`));

function askDialog(r, onDone) {
  const name = h("input", { required: true, maxlength: 60, autocomplete: "name" });
  const note = h("input", { maxlength: 200 });
  openDialog(tr`Xin vào ${r.name}`, [!state && h("label", {}, tr`Tên của bạn`, name), h("label", {}, tr`Lời nhắn cho chủ phòng (không bắt buộc)`, note)], tr`Gửi lời xin`, async () => {
    const { token: ask } = await api("ask", { roomId: r.id, name: name.value, note: note.value });
    if (ask) localStorage.setItem("office-ask", JSON.stringify({ token: ask, room: r.name }));
    toast(tr`Đã gửi, chờ chủ phòng duyệt`);
    onDone();
  });
}

const roomRows = (rooms, onDone) => rooms.map((r) => h("div", { cls: "dir-row" },
  h("span", { cls: `room-av ${toneCls(`phong-${r.id}`)}`, "aria-hidden": "true" }, initials(r.name, true)),
  h("span", { cls: "grow" }, h("b", {}, r.name), h("br"), h("span", { cls: "muted" }, tr`${r.by}, ${r.people} người, ${r.near ? tr`cùng mạng với bạn` : tr`công khai`}`)),
  r.asked ? h("span", { cls: "tag" }, tr`Chờ duyệt`) : h("button", { cls: "main", onclick: () => askDialog(r, onDone) }, tr`Xin vào`)));

let askTimer;
let askTurn;
/** Người chưa có tài khoản đang chờ duyệt: hỏi kết quả mỗi 5 giây, được duyệt thì vào luôn. */
function waitForAnswer(ask) {
  clearTimeout(askTimer);
  const turn = (askTurn = {}); // Vẽ lại vì đổi tiếng thì vòng hỏi cũ tự dừng.
  redraw = () => waitForAnswer(ask);
  const stop = (text) => { askTurn = null; clearTimeout(askTimer); localStorage.removeItem("office-ask"); if (text) toast(text); showLogin(); };
  app.replaceChildren(h("main", { cls: "login" }, h("section", { cls: "card" }, h("h1", {}, tr`Đang chờ duyệt`), h("p", {}, tr`Chủ phòng "${ask.room}" đồng ý là trang này tự vào phòng.`), h("button", { cls: "plain", onclick: () => stop() }, tr`Thôi, không xin nữa`), languageButton())));
  const check = async () => {
    const r = await fetch("/api/ask/status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: ask.token }) }).then(async (x) => ({ code: x.status, ...(await x.json()) })).catch(() => ({}));
    if (turn !== askTurn) return;
    if (r.code === 410) return stop(tr`Lời xin đã hết hạn`);
    if (r.status === "no") return stop(tr`Chủ phòng chưa đồng ý`);
    if (r.status !== "yes") { askTimer = setTimeout(check, 5000); return; }
    token = null;
    sessionStorage.removeItem("office-token");
    localStorage.removeItem("office-token");
    localStorage.removeItem("office-ask");
    history.replaceState(null, "", `#phong-${r.roomId}`);
    await boot();
  };
  check();
}

function askCards(roomId = null) {
  return state.asks.filter((a) => roomId === null || a.room_id === roomId).map((a) => {
    const answer = (accept) => act(async () => { await api(`asks/${a.id}`, { accept }); await refresh(); });
    return h("article", { cls: "card" }, h("h2", {}, tr`${a.name} xin vào "${a.room}"`), h("p", { cls: "muted" }, `${a.near ? tr`Cùng mạng với bạn, tên do họ tự khai.` : tr`Từ mạng khác, tên do họ tự khai.`} ${time(a.created)}`), a.note && h("p", {}, a.note),
      h("div", { cls: "row" }, h("button", { cls: "main", onclick: answer(true) }, tr`Cho vào`), h("button", { cls: "plain", onclick: answer(false) }, tr`Từ chối`)));
  });
}

// ---- Đăng nhập ----

async function logout(notifyServer = true) {
  if (notifyServer) await fetch("/api/logout", { method: "POST", credentials: "same-origin", headers: { "x-deskby-client": "web", ...(token && { authorization: `Bearer ${token}` }) } }).catch(() => {});
  sessionStorage.removeItem("office-token");
  localStorage.removeItem("office-token");
  token = null;
  state = null;
  room = null;
  around = [];
  clearInterval(pendingAskTimer);
  pendingAskTimer = null;
  known = null;
  stream?.abort();
  stream = null;
  showLogin();
}

async function showLogin() {
  redraw = showLogin;
  const ask = JSON.parse(localStorage.getItem("office-ask") ?? "null");
  if (ask) return waitForAnswer(ask);
  const found = await api("directory", undefined, { silent401: true }).catch(() => ({ rooms: [] }));
  const { demo } = await fetch("/api/login").then((r) => r.json()).catch(() => ({}));
  const enter = async (body) => {
    const res = await api("login", body);
    if (body.demo) {
      token = res.token;
      sessionStorage.setItem("office-token", token);
    } else {
      token = null;
      sessionStorage.removeItem("office-token");
      localStorage.removeItem("office-token");
    }
    wrongPass = 0;
    await boot();
  };
  const back = sessionStorage.getItem("office-invite");
  const regName = h("input", { required: true, maxlength: 60, autocomplete: "name", placeholder: tr`Ví dụ: Lê Văn Bình` });
  const regPass = h("input", { type: "password", required: true, minlength: 6, maxlength: 128, autocomplete: "new-password" });
  const regPass2 = h("input", { type: "password", required: true, minlength: 6, maxlength: 128, autocomplete: "new-password" });
  const registerForm = h("form", {
    cls: "stack",
    onsubmit: act(async () => {
      if (regPass.value !== regPass2.value) throw new Error(tr`Hai lần nhập mật khẩu chưa khớp`);
      await api("register", { name: regName.value, password: regPass.value });
      token = null;
      sessionStorage.removeItem("office-token");
      localStorage.removeItem("office-token");
      wrongPass = 0;
      await boot();
    }),
  },
    h("p", { cls: "muted" }, found.rooms.length > 0
      ? tr`Hiện có ${found.rooms.length} phòng đang mở. Đặt tên và mật khẩu để vào xem và xin vào phòng.`
      : tr`Đặt tên và mật khẩu lần đầu để vào Deskby bản web (chỉ dùng phòng; muốn gắn agent thì cài app Desktop).`),
    h("label", {}, tr`Tên của bạn`, regName),
    h("label", {}, tr`Mật khẩu (tối thiểu 6 ký tự)`, regPass),
    h("label", {}, tr`Nhập lại mật khẩu`, regPass2),
    h("button", { cls: "main" }, tr`Vào Deskby`));

  const loginName = h("input", { required: true, maxlength: 60, autocomplete: "username" });
  const loginPass = h("input", { type: "password", required: true, maxlength: 128, autocomplete: "current-password" });
  const passwordForm = h("form", {
    cls: "stack",
    onsubmit: act(async () => {
      try {
        await enter({ name: loginName.value, password: loginPass.value });
      } catch (error) {
        wrongPass += 1;
        if (wrongPass >= 3) showLogin();
        throw error;
      }
    }),
  },
    h("label", {}, tr`Tên hiển thị`, loginName),
    h("label", {}, tr`Mật khẩu`, loginPass),
    wrongPass >= 3 && h("p", { cls: "sys warn" }, tr`Quên mật khẩu? Tạo tài khoản mới bằng tên khác hoặc nhờ quản trị đặt lại hay xoá tài khoản cũ.`),
    h("button", { cls: "main" }, tr`Đăng nhập`));

  const code = h("input", { type: "password", autocomplete: "current-password", required: true });
  const linkForm = h("form", { cls: "stack", onsubmit: act(() => enter({ code: code.value.trim().replace(/^.*#vao-/, "") })) },
    h("label", {}, tr`Dán link riêng của bạn`, code),
    h("button", { cls: "main" }, tr`Vào Deskby`));

  const tabs = h("div", { cls: "seg" },
    h("button", { type: "button", cls: loginTab === "register" ? "active" : "", onclick: () => { loginTab = "register"; showLogin(); } }, tr`Người mới`),
    h("button", { type: "button", cls: loginTab === "login" ? "active" : "", onclick: () => { loginTab = "login"; showLogin(); } }, tr`Đã có tài khoản`));

  app.replaceChildren(h("main", { cls: "login" }, h("section", { cls: "card" },
    h("div", { cls: "login-head" }, h("div", { cls: "brand" }, h("span", { cls: "brand-mark" }, "D"), "Deskby"), languageButton("lang-pill")),
    demo?.length
      ? [h("p", { cls: "muted" }, tr`Bản thử với agent giả. Mở hai thẻ trình duyệt để đóng hai vai.`), h("div", { cls: "stack" }, demo.map((m) => h("button", { onclick: act(() => enter({ demo: m.id })) }, tr`Vào vai ${m.name}`)))]
      : [
        tabs,
        loginTab === "register" ? registerForm : passwordForm,
        h("details", { cls: "stack" }, h("summary", {}, tr`Tôi đã có link riêng`), linkForm),
      ],
    back && h("button", { cls: "plain", onclick: () => { location.hash = back; location.reload(); } }, tr`Quay lại link mời`))));
}

async function showInvite(invite) {
  redraw = () => showInvite(invite);
  const look = await api("invite", { token: invite }).catch((error) => ({ error: error.message }));
  const card = (...body) => app.replaceChildren(h("main", { cls: "login" }, h("section", { cls: "card" }, body, languageButton())));
  const leave = () => { sessionStorage.removeItem("office-invite"); location.hash = ""; location.reload(); };
  if (look.error) return card(h("h1", {}, tr`Không vào được phòng`), h("p", {}, look.error), h("button", { onclick: leave }, tr`Về Deskby`));
  const known = await api("state", undefined, { silent401: true }).catch(() => null);
  const name = h("input", { required: true, maxlength: 60, autocomplete: "name", placeholder: tr`Ví dụ: Lê Văn Bình` });
  const join = act(async () => {
    const result = await api("invite", { token: invite, join: true, name: name.value });
    if (result.token) {
      token = null;
      sessionStorage.removeItem("office-token");
      localStorage.removeItem("office-token");
    }
    sessionStorage.removeItem("office-invite");
    history.replaceState(null, "", `#phong-${result.roomId}`);
    await boot();
  });
  card(h("p", { cls: "muted" }, tr`${look.by} mời bạn vào phòng`), h("h1", {}, look.room),
    h("form", { cls: "stack", onsubmit: join }, known ? h("p", {}, tr`Bạn vào bằng tên ${known.me.name}.`) : h("label", {}, tr`Tên của bạn`, name), h("button", { cls: "main" }, tr`Vào phòng`)),
    !known && h("button", { cls: "plain", onclick: () => { sessionStorage.setItem("office-invite", location.hash); history.replaceState(null, "", "#"); showLogin(); } }, tr`Tôi đã có link riêng`));
}

// ---- Thông báo ----

const canNotify = () => isSecureContext && "Notification" in window;
let audio;
function beep() {
  try {
    audio ??= new AudioContext();
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 660;
    gain.gain.setValueAtTime(0.08, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.25);
    tone.connect(gain).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.25);
  } catch { /* trình duyệt chưa cho phát tiếng */ }
}

function announce(title, body, key) {
  beep();
  if (!canNotify() || Notification.permission !== "granted") return;
  const n = new Notification(title, { body: body.slice(0, 180), tag: `office-${key}` });
  n.onclick = () => { window.focus(); open(key); n.close(); };
}

/** Báo tin của người khác khi đang ở thẻ khác hoặc phòng khác. Lần tải đầu chỉ ghi nhận. */
function watchNew() {
  const now = { rooms: new Map(state.rooms.map((r) => [r.id, r.last?.id ?? 0])), jobs: new Set(state.inbox.map((j) => `${j.id}-${j.status}`)) };
  if (known) {
    for (const r of state.rooms) {
      const away = document.hidden || !document.hasFocus() || page !== r.id;
      if (r.last && r.last.id > (known.rooms.get(r.id) ?? 0) && r.last.memberId !== state.me.id && away) announce(`${r.last.role === "agent" ? tr`Agent của ${r.last.name}` : r.last.name}, ${r.name}`, r.last.text, r.id);
    }
    const fresh = state.inbox.find((j) => !known.jobs.has(`${j.id}-${j.status}`));
    if (fresh) announce(tr`${fresh.requester} cần bạn quyết`, fresh.text, "inbox");
  }
  known = now;
}

const notifyRow = () => canNotify() && Notification.permission === "default" && h("button", { cls: "ask", onclick: act(async () => { await Notification.requestPermission(); render(); }) }, tr`Bật thông báo khi có tin`);

// ---- Khung ----

function sideBar() {
  const unreadBadge = (n) => n > 0 && h("span", { cls: "count", title: tr`Có tin mới` }, n > 99 ? "99+" : String(n));
  const roomLink = (r) => h("button", { cls: "item", "aria-current": String(page === r.id), onclick: () => open(r.id) },
    h("span", { cls: `room-av ${toneCls(`phong-${r.id}`)}`, "aria-hidden": "true" }, initials(r.name, true)),
    h("span", { cls: "grow" }, h("b", {}, r.name), h("span", { cls: "muted" }, r.last ? (r.last.role === "system" ? trText(r.last.text) : (r.last.text || tr`Ảnh đính kèm`)) : tr`Chưa có tin`)),
    r.id !== page && unreadBadge(r.unread));
  const pendingCount = state.inbox.length + state.asks.length;
  const homeTitle = state.me.webOnly ? tr`Phòng mở` : tr`Chờ bạn quyết`;
  const q = fold(roomFilter.trim());
  const matches = (r) => !q || fold(r.name).includes(q);
  const active = state.rooms.filter((r) => !r.closed && matches(r));
  const closed = state.rooms.filter((r) => r.closed && matches(r));
  const filterBox = state.rooms.length >= 4 && h("div", { cls: "side-search" },
    h("input", {
      type: "search",
      "data-keep": "room-filter",
      value: roomFilter,
      placeholder: tr`Tìm phòng...`,
      "aria-label": tr`Tìm phòng`,
      oninput: (e) => { roomFilter = e.target.value; render(); },
    }));
  return h("aside", { cls: "side" },
    h("header", {}, h("div", { cls: "brand" }, h("span", { cls: "brand-mark" }, "D"), "Deskby")),
    filterBox,
    h("nav", { "aria-label": tr`Phòng` },
      h("button", { cls: "item", "aria-current": String(page === "inbox"), onclick: () => open("inbox") },
        h("span", { cls: "room-av home", "aria-hidden": "true" }, homeIcon()),
        h("span", { cls: "grow" }, h("b", {}, homeTitle)),
        unreadBadge(pendingCount)),
      h("h3", {}, tr`Phòng`), active.length ? active.map(roomLink) : h("p", { cls: "muted item" }, tr`Chưa có phòng nào`),
      closed.length > 0 && [h("h3", {}, tr`Đã đóng`), closed.map(roomLink)]),
    notifyRow(),
    h("div", { cls: "side-foot" },
      h("button", { cls: "me", onclick: () => open("agent") },
        h("span", { cls: `room-av ${toneCls(state.me.id)}`, "aria-hidden": "true" }, initials(state.me.name)),
        h("span", { cls: "grow" }, h("b", {}, state.me.name), state.me.webOnly ? h("span", { cls: "muted" }, tr`Tài khoản web`) : agentLine(state.me.agent))),
      languageButton("lang-pill")));
}

const backButton = () => h("button", { cls: "icon-btn back", type: "button", "aria-label": tr`Quay lại`, onclick: () => { document.querySelector(".shell").classList.remove("open"); } }, backIcon());

function render() {
  if (!state) return;
  const old = document.activeElement?.dataset?.keep;
  const caret = old && [document.activeElement.selectionStart, document.activeElement.selectionEnd];
  const feed = document.querySelector(".feed");
  const stick = !feed || feed.dataset.page !== String(page) || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
  const top = feed?.scrollTop;
  const wasOpen = document.querySelector(".shell.open") || page !== "inbox";
  const [main, panel] = page === "inbox" ? inboxPage() : page === "agent" ? agentPage() : room ? roomPage() : [h("section", { cls: "main-col" }), null];
  const withPanel = !!(panel && showPanel);
  app.replaceChildren(...[h("div", { cls: `shell${wasOpen ? " open" : ""}${withPanel ? " with-panel" : ""}` }, sideBar(), main, withPanel && panel),
    offline && h("p", { cls: "offline", role: "status" }, tr`Mất kết nối Deskby, đang nối lại. Tin gửi lúc này sẽ không đi.`)].filter(Boolean));
  const next = document.querySelector(".feed");
  if (next) { next.dataset.page = String(page); next.scrollTop = typeof page === "number" && stick ? next.scrollHeight : top ?? 0; }
  if (old) {
    const el = document.querySelector(`[data-keep="${old}"]`);
    el?.focus({ preventScroll: true });
    if (caret?.[0] != null) el?.setSelectionRange(...caret);
  }
  document.title = state.inbox.length ? `(${state.inbox.length}) Deskby` : "Deskby";
}

/** Ô nhập giữ được nội dung khi màn hình vẽ lại. */
const field = (key, tag, props = {}) => h(tag, { ...props, "data-keep": key, value: drafts.get(key) ?? props.value ?? "", oninput: (e) => { drafts.set(key, e.target.value); props.oninput?.(e); } });

// ---- Phòng ----

/** Tên agent và link trong tin. Dấu câu dính cuối link thì để ngoài. */
function withMentions(text) {
  return text.split(/(@agent-[a-z0-9_]+|https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}])/gi).map((part, i) => {
    if (i % 2 === 0) return part;
    return part.startsWith("@") ? h("span", { cls: "at" }, part) : h("a", { cls: "link", href: part, target: "_blank", rel: "noopener noreferrer" }, part);
  });
}

/** Tin người gõ: giữ nguyên chữ và xuống dòng, chỉ dựng khối mã, mã trong dòng, link và tên agent. */
function humanText(text) {
  return text.split(/```[^\n`]*\n([\s\S]*?)\n?```\n?/g).flatMap((chunk, i) => {
    if (i % 2) return [h("pre", {}, chunk)];
    const plain = chunk.replace(/\n$/, "");
    return plain ? [h("p", {}, plain.split(/`([^`\n]+)`/g).flatMap((part, j) => (j % 2 ? [h("code", {}, part)] : withMentions(part))))] : [];
  });
}

/** Định dạng gọn cho tin nhắn của Agent (code, in đậm, danh sách) bằng DOM thuần, không dùng innerHTML. */
function renderInlineMd(line) {
  const out = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  for (const m of line.matchAll(re)) {
    if (m.index > last) out.push(...withMentions(line.slice(last, m.index)));
    const tok = m[0];
    if (tok.startsWith("`")) out.push(h("code", {}, tok.slice(1, -1)));
    else out.push(h("strong", {}, tok.slice(2, -2)));
    last = m.index + tok.length;
  }
  if (last < line.length) out.push(...withMentions(line.slice(last)));
  return out;
}

function renderAgentBody(text) {
  const blocks = [];
  const parts = String(text ?? "").split(/```([^\n]*)\n([\s\S]*?)```/g);
  for (let i = 0; i < parts.length; i += 3) {
    const chunk = parts[i].trim();
    if (chunk) {
      const lines = chunk.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (/^#{1,3}\s+/.test(trimmed)) blocks.push(h("p", { cls: "md-h" }, ...renderInlineMd(trimmed.replace(/^#{1,3}\s+/, ""))));
        else if (/^[-*]\s+/.test(trimmed)) blocks.push(h("p", { cls: "md-li" }, "• ", ...renderInlineMd(trimmed.replace(/^[-*]\s+/, ""))));
        else blocks.push(h("p", {}, ...renderInlineMd(line)));
      }
    }
    if (i + 2 < parts.length) blocks.push(h("pre", {}, parts[i + 2].replace(/\n$/, "")));
  }
  return h("div", { cls: "text md" }, blocks.length ? blocks : [withMentions(text)]);
}

function splitQuote(text) {
  const lines = String(text ?? "").split("\n");
  let n = 0;
  while (n < lines.length && lines[n].startsWith(">")) n++;
  return { quote: lines.slice(0, n).map((l) => l.replace(/^>\s?/, "")).join("\n"), body: lines.slice(n).join("\n").trim() };
}

function renderAttachments(roomId, attachments) {
  if (!attachments?.length) return null;
  return h("div", { cls: "msg-imgs" }, attachments.map((a) => {
    const src = `/api/rooms/${roomId}/files/${a.id}`;
    return h("button", {
      type: "button",
      cls: "img-thumb",
      "aria-label": a.name || tr`Xem ảnh`,
      onclick: () => openImageLightbox(src, a.name),
    }, h("img", {
      src,
      alt: a.name || tr`Ảnh đính kèm`,
      loading: "lazy",
      onload: () => {
        const feed = document.querySelector(".feed");
        if (feed && feed.scrollHeight - feed.scrollTop - feed.clientHeight < 360) feed.scrollTop = feed.scrollHeight;
      },
    }));
  }));
}

function openImageLightbox(src, name) {
  dialog.replaceChildren(h("div", { cls: "stack img-lightbox" },
    h("div", { cls: "row" }, h("b", { cls: "grow" }, name || tr`Ảnh`), h("a", { href: src, download: name || "image.png", cls: "plain-link" }, tr`Tải xuống`), h("button", { type: "button", cls: "icon-btn", "aria-label": tr`Đóng`, onclick: () => dialog.close() }, closeIcon())),
    h("img", { src, alt: name || tr`Ảnh đính kèm` })));
  dialog.showModal();
}

function jumpToMessage(msgId) {
  const el = document.querySelector(`[data-msg-id="${msgId}"]`);
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("msg-flash");
  void el.offsetWidth;
  el.classList.add("msg-flash");
  return true;
}

function renderHumanBody(roomId, m) {
  const { quote, body } = splitQuote(m.text);
  const imgs = renderAttachments(roomId, m.attachments);
  const imgOnly = !quote && !body && !!imgs;
  return h("div", { cls: `text${imgOnly ? " img-only" : ""}` },
    quote && h("div", { cls: "quote-bar" }, quote),
    body && humanText(body),
    imgs);
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(tr`Không đọc được ảnh`));
    reader.readAsDataURL(file);
  });
}

function roomPage() {
  const mine = room.members.find((m) => m.id === state.me.id) ?? { id: state.me.id, agentJoined: false, canInvite: false };
  const isCreator = room.createdBy === state.me.id;
  const agents = room.members.filter((m) => m.agentJoined);
  const key = `chat-${room.id}`;
  const roomId = room.id;
  const pendingFiles = draftFiles.get(roomId) ?? [];
  const mentionBox = h("div", { cls: "mentions", hidden: true, role: "listbox" });
  let mentionItems = [];
  let mentionIdx = 0;
  let searchTimer = null;

  const insertMention = (item) => {
    const pos = box.selectionStart ?? box.value.length;
    const before = box.value.slice(0, pos);
    const after = box.value.slice(pos);
    const replaced = before.replace(/(^|\s)@[^\s@]*$/, `$1${item.insert} `);
    box.value = replaced + after;
    drafts.set(key, box.value);
    const caret = replaced.length;
    box.focus();
    box.setSelectionRange(caret, caret);
    autoGrow();
    mentionBox.hidden = true;
    mentionItems = [];
  };

  const renderMentions = () => {
    const pos = box.selectionStart ?? box.value.length;
    const match = /(?:^|\s)@([^\s@]*)$/.exec(box.value.slice(0, pos));
    if (!match) { mentionBox.hidden = true; mentionItems = []; return; }
    const q = fold(match[1]);
    const list = [
      ...agents.map((a) => {
        const p = person(a.id);
        return { insert: `@agent-${a.id}`, label: a.id === state.me.id ? tr`Agent của bạn` : tr`Agent của ${p.name}`, sub: `@agent-${a.id}`, bot: true, agentState: p.agent?.state, search: fold(`agent-${a.id} ${a.id} ${p.name}`) };
      }),
      ...room.members.filter((m) => m.id !== state.me.id).map((m) => {
        const p = person(m.id);
        return { insert: `@${p.name}`, label: p.name, sub: p.online ? tr`Đang online` : tr`Thành viên`, bot: false, online: !!p.online, id: m.id, search: fold(`${m.id} ${p.name}`) };
      }),
    ].filter((x) => !q || x.search.includes(q));
    mentionItems = list;
    mentionIdx = Math.min(mentionIdx, Math.max(0, list.length - 1));
    if (!list.length) { mentionBox.hidden = true; return; }
    mentionBox.hidden = false;
    mentionBox.replaceChildren(...list.map((item, i) => h("button", {
      type: "button",
      cls: `mention-item${i === mentionIdx ? " active" : ""}`,
      role: "option",
      "aria-selected": String(i === mentionIdx),
      onpointerdown: (e) => { e.preventDefault(); insertMention(item); },
      onmousedown: (e) => { e.preventDefault(); insertMention(item); },
    },
      h("span", { cls: "row" },
        item.bot
          ? h("span", { cls: "mini-bot", "aria-hidden": "true" }, botIcon())
          : h("span", { cls: `mini-av ${toneCls(item.id)}`, "aria-hidden": "true" }, initials(item.label), item.online && h("span", { cls: "dot-on" })),
        h("b", {}, item.label)),
      h("span", { cls: "muted" }, item.bot && item.agentState === "ready" ? `${item.sub} · ${tr`sẵn sàng`}` : item.sub))));
  };

  const attachImages = async (fileList) => {
    const imgs = [...(fileList ?? [])].filter((f) => f.type?.startsWith("image/"));
    if (!imgs.length) return;
    const current = [...(draftFiles.get(roomId) ?? [])];
    for (const file of imgs) {
      if (current.length >= 3) { toast(tr`Mỗi tin tối đa 3 ảnh`); break; }
      if (file.size > 5 * 1024 * 1024) { toast(tr`Ảnh tối đa 5 MB`); continue; }
      try {
        const data = await fileToDataUrl(file);
        const uploaded = await api(`rooms/${roomId}/files`, { data, name: file.name || "screenshot.png" });
        current.push({ ...uploaded, preview: data });
      } catch (error) { toast(error.message); }
    }
    draftFiles.set(roomId, current);
    render();
  };

  const autoGrow = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 160)}px`; };
  const box = field(key, "textarea", {
    rows: 1, "aria-label": tr`Tin nhắn`, placeholder: agents.length ? tr`Nhắn vào phòng, gõ @ để nhắc...` : tr`Nhắn vào phòng...`,
    oninput: () => { autoGrow(); renderMentions(); },
    onclick: () => renderMentions(),
    onkeyup: (e) => { if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) renderMentions(); },
    onblur: () => { mentionBox.hidden = true; },
    onpaste: (e) => {
      const files = [...(e.clipboardData?.items ?? [])].filter((it) => it.type.startsWith("image/")).map((it) => it.getAsFile()).filter(Boolean);
      if (files.length) { e.preventDefault(); void attachImages(files); }
    },
    onkeydown: (e) => {
      if (!mentionBox.hidden && mentionItems.length) {
        if (e.key === "ArrowDown") { e.preventDefault(); mentionIdx = (mentionIdx + 1) % mentionItems.length; renderMentions(); return; }
        if (e.key === "ArrowUp") { e.preventDefault(); mentionIdx = (mentionIdx - 1 + mentionItems.length) % mentionItems.length; renderMentions(); return; }
        if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(mentionItems[mentionIdx]); return; }
        if (e.key === "Escape") { e.preventDefault(); mentionBox.hidden = true; mentionItems = []; return; }
      }
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    },
  });
  queueMicrotask(() => { if (box.value) autoGrow(); if (document.activeElement === box) renderMentions(); });
  const send = act(async () => {
    const text = box.value.trim();
    const files = draftFiles.get(roomId) ?? [];
    if (!text && !files.length) return;
    await api(`rooms/${roomId}/messages`, { text, attachments: files.map(({ id, mime, name }) => ({ id, mime, name })) });
    drafts.delete(key);
    draftFiles.delete(roomId);
    box.value = "";
    box.style.height = "";
    await refresh();
    document.querySelector(`[data-keep="${key}"]`)?.focus();
  });
  const quoteText = (m) => m.text.split("\n").filter((l) => !l.startsWith(">")).join("\n").trim().slice(0, 240).split("\n").map((l) => `> ${l}`).join("\n");
  const messages = [];
  room.messages.forEach((m, i) => {
    const prev = room.messages[i - 1];
    const newDay = !prev || dayKey(prev.created) !== dayKey(m.created);
    if (newDay) messages.push(h("div", { cls: "day-sep" }, h("span", {}, dayLabel(m.created))));
    if (m.role === "system") {
      messages.push(h("p", { cls: `sys${/đã chết|chưa làm được|Chưa chuyển|gặp lỗi/.test(m.text) ? " bad" : /quyết|Chưa rõ|dừng ở đây|30 ngày/.test(m.text) ? " warn" : ""}` }, trText(m.text)));
      return;
    }
    const isMine = m.member_id === state.me.id;
    const isAgent = m.role === "agent";
    const first = newDay || prev.role !== m.role || prev.member_id !== m.member_id || m.created - prev.created > GROUP_MS;
    const senderLabel = isAgent ? (isMine ? tr`Agent của bạn` : tr`Agent của ${m.name}`) : isMine ? tr`Bạn` : m.name;
    const avatar = isMine && !isAgent
      ? null
      : first
        ? h("span", { cls: `face${isAgent ? " bot" : ` ${toneCls(m.member_id || m.name)}`}`, "aria-hidden": "true" }, isAgent ? botIcon() : initials(m.name))
        : h("span", { cls: "face spacer", "aria-hidden": "true" });
    const actions = h("div", { cls: "msg-actions" },
      !room.closed && m.text && h("button", { type: "button", cls: "msg-act", onclick: () => { box.value = `${quoteText(m)}\n${box.value}`; drafts.set(key, box.value); autoGrow(); box.focus(); } }, tr`Trả lời`),
      h("button", { type: "button", cls: "msg-act", onclick: act(async () => { await api(`rooms/${roomId}/messages/${m.id}/pin`, { pinned: !m.pinned }); await refresh(); }) }, m.pinned ? tr`Bỏ ghim` : tr`Ghim`),
      m.text && h("button", { type: "button", cls: "msg-act", onclick: act(async () => { await navigator.clipboard.writeText(m.text); toast(tr`Đã chép`); }) }, tr`Chép`));
    messages.push(h("article", { cls: `msg ${m.role}${isMine ? " mine" : ""}${first ? " first" : ""}`, "data-msg-id": String(m.id) },
      avatar,
      h("div", { cls: "bubble-col" },
        first && h("p", { cls: "who" }, h("b", {}, senderLabel), ` · ${clockOnly(m.created)}`, m.pinned && h("span", { cls: "pin-tag" }, tr`Đã ghim`)),
        h("div", { cls: "bubble-wrap" }, isAgent ? renderAgentBody(m.text) : renderHumanBody(roomId, m), actions))));
  });
  const live = room.jobs.filter((j) => ["web", "running", "queued"].includes(j.status)).reverse().map((j) => h("p", { cls: "sys working" }, j.status === "queued" ? tr`Agent của ${person(j.owner_id).name} đang chờ tới lượt` : tr`Agent của ${person(j.owner_id).name} đang làm`));
  const pendingHere = [...askCards(room.id), ...state.inbox.filter((j) => j.room_id === room.id).map((j) => jobCard(j, { inRoom: true }))];
  const onlineCount = room.members.filter((m) => person(m.id).online).length;
  const subParts = room.closed ? [tr`Đã đóng`] : [tr`${room.members.length} người`, onlineCount > 0 && tr`${onlineCount} đang online`, agents.length > 0 && tr`${agents.length} agent`].filter(Boolean);
  const subtitle = subParts.join(" · ");

  const pinnedList = room.pinned ?? [];
  const showPinnedDialog = () => openDialog(tr`Tin đã ghim (${pinnedList.length})`, h("div", { cls: "stack" }, pinnedList.map((p) =>
    h("div", { cls: "dir-row" },
      h("div", { cls: "grow" }, h("b", {}, p.role === "agent" ? tr`Agent của ${p.name}` : p.name), " ", h("span", { cls: "muted" }, time(p.created)), h("p", { cls: "pin-preview" }, p.text || tr`Ảnh đính kèm`)),
      h("button", { type: "button", cls: "plain", onclick: () => { dialog.close(); if (!jumpToMessage(p.id)) toast(tr`Tin này nằm xa hơn 300 tin gần nhất`); } }, tr`Xem`),
      h("button", { type: "button", cls: "plain", onclick: act(async () => { await api(`rooms/${roomId}/messages/${p.id}/pin`, { pinned: false }); dialog.close(); await refresh(); }) }, tr`Bỏ ghim`)))), "", null);
  const pinBar = pinnedList.length > 0 && h("div", { cls: "pin-bar" },
    h("button", { type: "button", cls: "pin-main", onclick: () => { if (pinnedList.length > 1) showPinnedDialog(); else if (!jumpToMessage(pinnedList[0].id)) showPinnedDialog(); } },
      h("span", { cls: "pin-ic", "aria-hidden": "true" }, pinIcon()),
      h("span", { cls: "grow" }, h("b", {}, pinnedList[0].role === "agent" ? tr`Agent của ${pinnedList[0].name}` : pinnedList[0].name), ": ", pinnedList[0].text || tr`Ảnh đính kèm`),
      pinnedList.length > 1 && h("span", { cls: "tag owner" }, `+${pinnedList.length - 1}`)),
    pinnedList.length === 1 && h("button", { type: "button", cls: "plain", onclick: act(async () => { await api(`rooms/${roomId}/messages/${pinnedList[0].id}/pin`, { pinned: false }); await refresh(); }) }, tr`Bỏ ghim`));

  const runSearch = (q) => {
    searchQuery = q;
    clearTimeout(searchTimer);
    if (!q.trim()) { searchResults = []; render(); return; }
    searchTimer = setTimeout(() => {
      api(`rooms/${roomId}/search?q=${encodeURIComponent(q.trim())}`).then((d) => { searchResults = d.results ?? []; render(); }).catch(() => {});
    }, 220);
  };
  const searchBar = showSearch && h("div", { cls: "search-bar" },
    h("div", { cls: "search-inner" },
      h("input", {
        type: "text",
        "data-keep": "room-search",
        value: searchQuery,
        placeholder: tr`Tìm tin nhắn trong phòng...`,
        "aria-label": tr`Tìm tin nhắn`,
        oninput: (e) => runSearch(e.target.value),
      }),
      h("button", { type: "button", cls: "icon-btn", "aria-label": tr`Đóng`, onclick: () => { showSearch = false; searchQuery = ""; searchResults = []; render(); } }, closeIcon())),
    searchQuery.trim() && h("div", { cls: "search-results" },
      searchResults.length
        ? searchResults.map((r) => h("button", {
            type: "button",
            cls: "search-hit",
            onclick: () => {
              if (jumpToMessage(r.id)) { showSearch = false; render(); }
              else openDialog(r.name, h("div", { cls: "stack" }, h("p", { cls: "muted" }, time(r.created)), h("p", {}, r.text)), "", null);
            },
          }, h("div", { cls: "row" }, h("b", {}, r.role === "agent" ? tr`Agent của ${r.name}` : r.name), h("span", { cls: "muted" }, time(r.created))), h("p", { cls: "muted" }, r.text.slice(0, 140))))
        : h("p", { cls: "muted" }, tr`Không tìm thấy tin nhắn nào.`)));

  const jumpBtn = h("button", { type: "button", cls: "jump-end", hidden: true, "aria-label": tr`Xuống tin mới nhất`, onclick: () => { feedEl.scrollTo({ top: feedEl.scrollHeight, behavior: "smooth" }); } }, downIcon());
  const feedEl = h("div", {
    cls: "feed",
    role: "log",
    onscroll: () => { jumpBtn.hidden = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 140; },
  }, h("div", { cls: "feed-inner" },
    messages.length ? messages : h("div", { cls: "empty" }, h("h2", {}, tr`Phòng mới`), h("p", { cls: "muted" }, tr`Nhắn việc cần nhờ hoặc gõ @ để gọi agent trong phòng.`)),
    live, pendingHere));

  const fileInput = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif", multiple: true, hidden: true, onchange: (e) => { void attachImages(e.target.files); e.target.value = ""; } });
  const pendingBar = pendingFiles.length > 0 && h("div", { cls: "pending-imgs" }, pendingFiles.map((f, idx) =>
    h("div", { cls: "pending-thumb" },
      h("img", { src: f.preview, alt: f.name }),
      h("button", { type: "button", cls: "thumb-x", "aria-label": tr`Bỏ ảnh`, onclick: () => { const next = pendingFiles.filter((_, j) => j !== idx); draftFiles.set(roomId, next); render(); } }, closeIcon()))));

  const main = h("section", {
    cls: "main-col",
    ondragover: (e) => { if (!room.closed) e.preventDefault(); },
    ondrop: (e) => { if (room.closed) return; e.preventDefault(); void attachImages(e.dataTransfer?.files); },
  },
    h("header", {},
      h("div", { cls: "head-title" },
        backButton(),
        h("span", { cls: `room-av ${toneCls(`phong-${room.id}`)}`, "aria-hidden": "true" }, initials(room.name, true)),
        h("div", { cls: "grow" }, h("h1", {}, room.name), h("p", { cls: "head-sub" }, subtitle))),
      h("div", { cls: "row" },
        h("button", { type: "button", cls: `icon-btn${showSearch ? " active" : ""}`, "aria-label": tr`Tìm tin nhắn`, title: tr`Tìm tin nhắn`, onclick: () => { showSearch = !showSearch; if (!showSearch) { searchQuery = ""; searchResults = []; } render(); if (showSearch) document.querySelector('[data-keep="room-search"]')?.focus(); } }, searchIcon()),
        h("button", { type: "button", cls: `icon-btn${showPanel ? " active" : ""}`, "aria-label": tr`Thông tin phòng`, title: tr`Thông tin phòng`, onclick: () => { showPanel = !showPanel; render(); } }, infoIcon()))),
    pinBar,
    searchBar,
    feedEl,
    jumpBtn,
    room.closed
      ? h("div", { cls: "composer-wrap" }, h("div", { cls: "composer row" }, h("span", { cls: "muted grow" }, tr`Phòng đã đóng, chỉ xem lại được.`), isCreator && h("button", { onclick: act(() => api(`rooms/${room.id}/closed`, { closed: false })) }, tr`Mở lại phòng`)))
      : h("div", { cls: "composer-wrap" }, h("div", { cls: "composer" },
        mentionBox,
        pendingBar,
        fileInput,
        h("form", { cls: "composer-box", onsubmit: send },
          h("button", { type: "button", cls: "icon-btn", "aria-label": tr`Gửi ảnh`, title: tr`Gửi ảnh (hoặc dán Ctrl+V)`, onclick: () => fileInput.click() }, imageIcon()),
          box,
          h("button", { cls: "main send-btn", "aria-label": tr`Gửi`, title: tr`Gửi` }, sendIcon())))));

  const renameRoomDialog = () => {
    const input = h("input", { required: true, maxlength: 120, value: room.name });
    openDialog(tr`Đổi tên phòng`, h("label", {}, tr`Tên phòng`, input), tr`Lưu`, async () => {
      await api(`rooms/${room.id}/name`, { name: input.value });
      await refresh();
      toast(tr`Đã lưu`);
    });
  };
  const leaveRoomDialog = () => openDialog(tr`Rời phòng ${room.name}`, h("p", {}, tr`Bạn sẽ rời khỏi phòng này và không nhận tin mới nữa.`), tr`Rời phòng`, async () => {
    const leavingId = room.id;
    page = "inbox";
    room = null;
    showPanel = false;
    showSearch = false;
    history.replaceState(null, "", "#");
    try {
      await api(`rooms/${leavingId}/remove`, { memberId: state.me.id });
    } catch (e) {
      page = leavingId;
      throw e;
    }
    await refresh();
    toast(tr`Đã rời phòng`);
  });
  const kickMemberDialog = (m, p) => openDialog(tr`Đưa ${p.name} ra khỏi phòng`, h("p", {}, tr`${p.name} sẽ không còn thấy tin nhắn mới của phòng này.`), tr`Đưa ra khỏi phòng`, async () => {
    await api(`rooms/${room.id}/remove`, { memberId: m.id });
    await refresh();
  });

  const panel = h("aside", { cls: "panel" },
    h("header", {}, h("h2", {}, tr`Thông tin phòng`), h("button", { type: "button", cls: "icon-btn", "aria-label": tr`Đóng`, onclick: () => { showPanel = false; render(); } }, closeIcon())),
    h("div", { cls: "panel-body" },
      !room.closed && !state.me.webOnly && h("section", { cls: "panel-sec" },
        h("label", { cls: "check" }, h("input", { type: "checkbox", checked: mine.agentJoined, onchange: act((e) => api(`rooms/${room.id}/agent`, { joined: e.target.checked })) }), tr`Cho agent của tôi vào phòng`)),
      h("section", { cls: "panel-sec" },
        h("h3", {}, tr`Thành viên (${room.members.length})`),
        room.members.map((m) => {
          const p = person(m.id);
          const isMe = m.id === state.me.id;
          return h("div", { cls: "person" },
            h("span", { cls: `face av-wrap ${toneCls(m.id)}`, "aria-hidden": "true" }, initials(p.name), p.online && h("span", { cls: "dot-on" })),
            h("div", { cls: "person-info" },
              h("div", { cls: "row" }, h("b", { cls: "grow" }, p.name, isMe ? ` (${tr`bạn`})` : ""), m.id === room.createdBy && h("span", { cls: "tag owner" }, tr`Chủ phòng`)),
              h("span", { cls: `muted${p.online ? " on-txt" : ""}` }, p.online ? tr`Đang online` : tr`Ngoại tuyến`),
              m.agentJoined ? agentLine(p.agent) : h("span", { cls: "muted" }, p.webOnly ? tr`Thành viên web` : tr`Không cho agent vào`),
              p.skills && h("span", { cls: "muted" }, p.skills),
              isCreator && !isMe && h("div", { cls: "row" },
                h("button", { cls: "plain", onclick: act(async () => { await api(`rooms/${room.id}/can-invite`, { memberId: m.id, allowed: !m.canInvite }); await refresh(); }) }, m.canInvite ? tr`Bỏ quyền mời` : tr`Cho mời người`),
                h("button", { cls: "plain", onclick: () => kickMemberDialog(m, p) }, tr`Đưa ra`))));
        })),
      !room.closed && isCreator && [h("div", { cls: "panel-sep" }), h("section", { cls: "panel-sec" }, seenBy(room.visibility, act((e) => api(`rooms/${room.id}/visibility`, { visibility: e.target.value }))))],
      !room.closed && (mine.canInvite || isCreator) && [h("div", { cls: "panel-sep" }), h("section", { cls: "panel-sec" },
        h("div", { cls: "row" },
          mine.canInvite && h("button", { cls: "main", onclick: act(inviteLink) }, tr`Mời bằng link`),
          mine.canInvite && room.members.length < state.members.length && h("button", { onclick: invite }, tr`Thêm người đã có`),
          isCreator && h("button", { onclick: renameRoomDialog }, tr`Đổi tên phòng`),
          isCreator && h("button", { onclick: act(() => api(`rooms/${room.id}/closed`, { closed: true })) }, tr`Đóng phòng`)))],
      h("div", { cls: "panel-sep" }),
      h("section", { cls: "panel-sec" },
        !isCreator && h("button", { cls: "danger", onclick: leaveRoomDialog }, tr`Rời phòng`),
        (isCreator || state.me.admin) && h("button", { cls: "danger", onclick: () => deleteRoomDialog(room) }, tr`Xoá phòng`))));
  return [main, panel];
}

function deleteRoomDialog(target) {
  openDialog(tr`Xoá phòng ${target.name}`, h("p", {}, tr`Phòng sẽ bị ẩn ngay khỏi mọi người và xoá vĩnh viễn sau 7 ngày.`), tr`Xoá phòng`, async () => {
    const prevPage = page;
    page = "inbox";
    room = null;
    showPanel = false;
    showSearch = false;
    history.replaceState(null, "", "#");
    try {
      await api(`rooms/${target.id}/delete`, {});
    } catch (e) {
      page = prevPage;
      throw e;
    }
    await refresh();
    toast(tr`Đã xoá phòng`);
  });
}

function pickPeople(people) {
  const checks = people.map((m) => [m.id, h("input", { type: "checkbox" })]);
  return { el: h("div", { cls: "stack" }, people.map((m, i) => h("label", { cls: "check" }, checks[i][1], h("span", {}, m.name, m.skills && h("span", { cls: "muted" }, ` · ${m.skills}`))))), ids: () => checks.filter(([, c]) => c.checked).map(([id]) => id) };
}

function openDialog(title, body, actionText, action) {
  const close = () => dialog.close();
  dialog.replaceChildren(h("form", { cls: "stack", onsubmit: act(async () => { if ((await action?.()) !== false) close(); }) }, h("h1", {}, title), body,
    h("div", { cls: "row" }, action && h("button", { cls: "main" }, actionText), h("button", { type: "button", onclick: close }, action ? tr`Thôi` : tr`Đóng`))));
  dialog.showModal();
}

async function inviteLink() {
  const { token: invite, link = `${location.origin}/#moi-${invite}` } = await api(`rooms/${room.id}/invites`, {});
  const id = room.id;
  const local = ["localhost", "127.0.0.1"].includes(new URL(link).hostname);
  openDialog(tr`Mời bằng link`, [h("p", {}, tr`Ai có link này đều vào được phòng, chỉ cần điền tên. Link dùng được 7 ngày.`), local && h("p", { cls: "sys bad" }, tr`Deskby đang chỉ mở trên máy này, người khác bấm link chưa vào được.`), h("pre", {}, link),
    h("div", { cls: "row" }, h("button", { type: "button", onclick: act(async () => { await navigator.clipboard.writeText(link); toast(tr`Đã chép link`); }) }, tr`Chép link`),
      h("button", { type: "button", cls: "plain", onclick: act(async () => { await api(`rooms/${id}/invites/revoke`, {}); dialog.close(); toast(tr`Đã huỷ mọi link mời của phòng này`); }) }, tr`Huỷ mọi link của phòng`))], "", null);
}

function invite() {
  const people = pickPeople(state.members.filter((m) => !room.members.some((x) => x.id === m.id)));
  openDialog(tr`Mời thêm người`, people.el, tr`Mời vào phòng`, async () => { for (const id of people.ids()) await api(`rooms/${room.id}/members`, { memberId: id }); });
}

// ---- Chờ bạn quyết ----

function jobCard(j, { inRoom = false } = {}) {
  const decide = (id, action, text) => act(async () => { await api(`jobs/${id}/decide`, { action, text: text?.() }); drafts.delete(`job-${id}`); openJobs.delete(id); await refresh(); });
  const dead = j.status === "dead";
  const plan = !!j.plan && !dead;
  const needsApproval = !plan && !dead && !j.suggestion;
  const editing = openJobs.has(j.id);
  const box = editing ? field(`job-${j.id}`, "textarea", { value: !plan && j.suggestion ? j.suggestion : "", "aria-label": tr`Câu trả lời hoặc lời dặn agent`, placeholder: plan ? tr`Dặn thêm cho agent` : tr`Tự trả lời, hoặc dặn agent cách làm` }) : null;
  const value = () => box?.value ?? "";
  return h("article", { cls: `card${inRoom ? " confirm-card" : ""}` },
    h("div", { cls: "row" },
      h("span", { cls: `tag${dead ? " bad" : ""}` }, dead ? tr`Agent chưa làm: ${why(j.reason)}` : needsApproval ? tr`Cần bạn duyệt` : tr`Cần bạn quyết`),
      h("span", { cls: "muted" }, inRoom ? tr`${j.requester}, ${time(j.created)}` : tr`${j.requester}, phòng ${j.room}, ${time(j.created)}`)),
    h("blockquote", {}, j.text),
    j.situation && h("p", { cls: "muted" }, trText(j.situation)),
    j.suggestion && !editing && h("div", { cls: "stack" }, h("h3", {}, plan ? tr`Cách sửa agent đề xuất` : tr`Agent đề xuất trả lời`), h("p", { cls: "offer" }, j.suggestion)),
    box,
    h("div", { cls: "row" },
      needsApproval && !editing && h("button", { cls: "main", onclick: decide(j.id, "retry") }, tr`Cho phép agent trả lời`),
      j.suggestion && !editing && (plan ? h("span", { cls: "muted" }, tr`Mở phòng trong app Deskby để cho agent sửa.`) : h("button", { cls: "main", onclick: decide(j.id, "approve") }, tr`Duyệt và gửi`)),
      editing && !plan && h("button", { cls: "main", onclick: decide(j.id, "reply", value) }, tr`Gửi câu của tôi`),
      editing && h("button", { onclick: decide(j.id, "instruct", value) }, tr`Dặn agent làm`),
      editing && h("button", { cls: "plain", onclick: () => { openJobs.delete(j.id); render(); } }, tr`Huỷ`),
      !editing && h("button", { onclick: () => { openJobs.add(j.id); render(); } }, j.suggestion && !plan ? tr`Sửa` : plan ? tr`Dặn thêm` : tr`Tự trả lời`),
      !editing && !plan && !needsApproval && h("button", { onclick: decide(j.id, "retry") }, dead ? tr`Thử lại` : tr`Agent làm lại`),
      !inRoom && h("button", { cls: "plain", onclick: () => open(j.room_id) }, tr`Mở phòng`),
      h("button", { cls: "plain", onclick: decide(j.id, "dismiss") }, tr`Bỏ qua`)));
}

function inboxPage() {
  const cards = [...askCards(), ...state.inbox.map((j) => jobCard(j))];
  const title = state.me.webOnly ? tr`Phòng mở` : tr`Chờ bạn quyết`;
  const emptyBox = state.me.webOnly
    ? (!around.length && h("div", { cls: "empty" }, h("h2", {}, state.rooms.length ? tr`Chọn một phòng bên trái` : tr`Chưa có phòng nào đang mở`), h("p", { cls: "muted" }, state.rooms.length ? tr`Chọn phòng ở thanh bên để trò chuyện và hỏi agent của đồng nghiệp.` : tr`Khi đồng nghiệp mở phòng công khai hoặc cùng mạng, phòng sẽ hiện ở đây để bạn xin vào.`)))
    : h("div", { cls: "empty" }, h("h2", {}, tr`Không có gì chờ bạn`), h("p", { cls: "muted" }, state.me.doneToday ? tr`Hôm nay agent của bạn đã tự xong ${state.me.doneToday} việc.` : tr`Việc nào agent không tự quyết được sẽ hiện ở đây.`));
  const recentNotices = !state.me.webOnly && state.notices.length > 0 && h("details", { cls: "card" }, h("summary", {}, tr`Tin báo gần đây (${state.notices.length})`), noticeList());
  return [h("section", { cls: "main-col" },
    h("header", {}, h("div", { cls: "head-title" }, backButton(), h("h1", {}, title))),
    h("div", { cls: "feed" }, h("div", { cls: "feed-inner cards" },
      state.me.webOnly ? [findRooms(), cards, emptyBox] : [cards.length ? cards : emptyBox, findRooms(), recentNotices])))];
}

const noticeStates = () => ({ sending: tr`đang gửi`, sent: tr`đã gửi Slack`, simulated: tr`chưa nối Slack, chỉ ghi ở đây`, no_slack_id: tr`chưa có id Slack` });
function noticeList() {
  return h("section", { cls: "stack" }, h("h3", {}, tr`Tin báo cho bạn`), state.notices.length ? state.notices.map((n) => h("div", {}, h("p", { cls: "muted" }, `${time(n.created)}, ${noticeStates()[n.status] ?? tr`gửi Slack lỗi`}`), h("p", { cls: "text" }, trText(n.text.split("\n").filter((l) => !/^https?:/.test(l)).join("\n"))))) : h("p", { cls: "muted" }, tr`Chưa có tin nào.`));
}

// ---- Agent của tôi ----

function agentPage() {
  const me = state.me;
  const myName = field("my-name", "input", { value: me.name, maxlength: 60, required: true, autocomplete: "name" });
  const curPass = h("input", { type: "password", autocomplete: "current-password", maxlength: 128 });
  const newPass = h("input", { type: "password", required: true, minlength: 6, maxlength: 128, autocomplete: "new-password" });
  const newPass2 = h("input", { type: "password", required: true, minlength: 6, maxlength: 128, autocomplete: "new-password" });
  const passwordCard = h("form", {
    cls: "card",
    onsubmit: act(async () => {
      if (newPass.value !== newPass2.value) throw new Error(tr`Hai lần nhập mật khẩu chưa khớp`);
      await api("me/password", { currentPassword: curPass.value, newPassword: newPass.value });
      curPass.value = "";
      newPass.value = "";
      newPass2.value = "";
      await refresh();
      toast(tr`Đã lưu mật khẩu`);
    }),
  },
    h("h2", {}, me.hasPassword ? tr`Đổi mật khẩu` : tr`Đặt mật khẩu đăng nhập`),
    me.hasPassword && h("label", {}, tr`Mật khẩu hiện tại`, curPass),
    h("label", {}, tr`Mật khẩu mới (tối thiểu 6 ký tự)`, newPass),
    h("label", {}, tr`Nhập lại mật khẩu mới`, newPass2),
    h("div", { cls: "row" }, h("button", {}, tr`Lưu mật khẩu`)));

  const deleteOwnAccount = () => openDialog(tr`Xoá tài khoản web`, h("p", {}, tr`Tài khoản web của bạn sẽ bị xoá khỏi mọi phòng và thoát ngay. Thao tác này không hoàn tác được.`), tr`Xoá tài khoản`, async () => {
    await api("me/delete", {});
    await logout(false);
    toast(tr`Đã xoá tài khoản`);
  });

  if (me.guest && !me.admin) {
    return [h("section", { cls: "main-col" }, h("header", {}, h("div", { cls: "head-title" }, backButton(), h("h1", {}, tr`Tài khoản của tôi`))),
      h("div", { cls: "feed" }, h("div", { cls: "feed-inner cards" },
        h("section", { cls: "card" }, h("h2", {}, tr`Bản web chỉ dùng cho phòng`), h("p", { cls: "muted" }, tr`Để tạo phòng hoặc gắn agent cá nhân chạy trên máy của bạn, hãy cài app Deskby Desktop.`)),
        h("form", { cls: "card", onsubmit: act(async () => { await api("me/name", { name: myName.value }); drafts.delete("my-name"); await refresh(); toast(tr`Đã lưu`); }) }, h("label", {}, tr`Tên hiển thị`, myName), h("div", { cls: "row" }, h("button", {}, tr`Đổi tên`))),
        passwordCard,
        h("details", { cls: "card", open: moreOpen, ontoggle: (e) => { moreOpen = e.target.open; } }, h("summary", {}, tr`Thêm`),
          h("div", { cls: "row" }, h("button", { cls: "plain", onclick: () => logout() }, tr`Thoát`), h("button", { cls: "danger", onclick: deleteOwnAccount }, tr`Xoá tài khoản`))))))];
  }

  const adminManage = me.admin && state.members.filter((m) => m.id !== me.id);
  const resetMemberPassword = (m) => openDialog(tr`Đặt lại mật khẩu cho ${m.name}`, h("p", {}, tr`Mật khẩu cũ sẽ bị xoá và tạo link đăng nhập một lần mới cho ${m.name}.`), tr`Đặt lại`, async () => {
    const { code } = await api(`members/${m.id}/reset-password`, {});
    openDialog(tr`Link vào`, [h("p", {}, tr`Gửi riêng link này cho ${m.name}, bấm là vào. Link chỉ hiện một lần.`), h("pre", {}, `${location.origin}/#vao-${code}`)], "", null);
    return false;
  });
  const deleteMemberDialog = (m) => openDialog(tr`Xoá tài khoản ${m.name}`, h("p", {}, tr`Tài khoản của ${m.name} sẽ bị xoá khỏi Deskby.`), tr`Xoá tài khoản`, async () => {
    await api(`members/${m.id}/delete`, {});
    await refresh();
    toast(tr`Đã xoá tài khoản`);
  });

  const skills = field("skills", "textarea", { value: me.skills, maxlength: 480, placeholder: tr`Ví dụ: Giao diện web, trang thanh toán` });
  const limit = field("limit", "input", { type: "number", min: 0, max: 1000, value: String(me.dailyLimit) });
  const slack = field("slack", "input", { value: me.slackId ?? "", placeholder: "U0…" });
  const enabled = h("input", { type: "checkbox", checked: me.enabled, onchange: act(async (e) => { await api("agent", { enabled: e.target.checked }); await refresh(); }) });
  const save = (keys, body) => act(async () => {
    await api("agent", body());
    for (const k of keys) drafts.delete(k);
    await refresh();
    toast(tr`Đã lưu`);
  });
  const files = h("input", { type: "file", multiple: true, accept: ".md,.txt,.csv,.json", hidden: true, onchange: act((e) => upload([...e.target.files])) });
  const drop = h("div", { cls: "drop", ondragover: (e) => { e.preventDefault(); drop.classList.add("over"); }, ondragleave: () => drop.classList.remove("over"), ondrop: act(async (e) => { drop.classList.remove("over"); await upload([...e.dataTransfer.files]); }) },
    h("span", { cls: "grow" }, tr`Kéo tài liệu vào đây`), h("button", { type: "button", onclick: () => files.click() }, tr`Chọn file`), files);
  const makeKey = () => openDialog(tr`Nối Claude trên máy`, h("p", {}, tr`Tạo khoá mới thì khoá cũ ngừng dùng được ngay.`), tr`Tạo khoá`, async () => {
    const { key } = await api("agent/key", {});
    const config = JSON.stringify({ office: location.origin, key, repo: tr`đường dẫn repo tri thức của bạn`, share: [] }, null, 2);
    openDialog(tr`Khoá của bạn`, [h("p", {}, tr`Lưu thành file station.json trong thư mục Deskby trên máy bạn. Khoá chỉ hiện một lần.`), h("pre", {}, config), h("p", {}, tr`Rồi mở app Claude, tạo phiên mới ở thư mục truc trong Deskby và nhắn: trực. Agent dùng tài khoản đang có sẵn trong app.`)], "", null);
    return false;
  });
  const gemini = h("input", { type: "password", autocomplete: "off", placeholder: tr`Dán khoá từ Google AI Studio`, "aria-label": tr`Khoá Gemini` });
  return [h("section", { cls: "main-col" }, h("header", {}, h("div", { cls: "head-title" }, backButton(), h("h1", {}, tr`Trợ lí của tôi`))),
    h("div", { cls: "feed" }, h("div", { cls: "feed-inner cards" },
      me.admin && !state.assistant && h("form", { cls: "card", onsubmit: act(async () => { await api("gemini", { key: gemini.value }); await refresh(); toast(tr`Đã bật trợ lí cho mọi người`); }) },
        h("h2", {}, tr`Bật trợ lí cho cả Deskby`), h("p", {}, tr`Dán một khoá Gemini là ai vào phòng cũng có trợ lí. Khoá chỉ lưu trên máy này, không ai khác thấy.`),
        gemini, h("p", { cls: "muted" }, tr`Khoá miễn phí thì Google được dùng nội dung gửi lên để cải thiện sản phẩm. Tài liệu nội bộ nên dùng khoá trả phí.`), h("div", { cls: "row" }, h("button", { cls: "main" }, tr`Bật trợ lí`))),
      h("section", { cls: "card" }, agentLine(me.agent), h("p", { cls: "muted" }, tr`Hôm nay đã tự xong ${me.doneToday} việc.`), h("label", { cls: "check" }, enabled, tr`Cho trợ lí nhận việc thay tôi`)),
      h("form", { cls: "card", onsubmit: act(async () => { await api("me/name", { name: myName.value }); drafts.delete("my-name"); await refresh(); toast(tr`Đã lưu`); }) }, h("label", {}, tr`Tên hiển thị`, myName), h("div", { cls: "row" }, h("button", {}, tr`Đổi tên`))),
      passwordCard,
      h("section", { cls: "card" }, h("h2", {}, tr`Tài liệu cho trợ lí`), h("p", { cls: "muted" }, tr`Trợ lí chỉ trả lời theo các file này, và ai hỏi cũng có thể biết nội dung. Chưa có file thì nó hỏi lại cho rõ rồi chuyển cho bạn.`), drop,
        me.knowledge.map((k) => h("div", { cls: "row" }, h("span", { cls: "grow file" }, k.name), h("span", { cls: "muted" }, tr`${Math.max(1, Math.round(k.size / 1000))} nghìn chữ cái`), h("button", { cls: "plain", "aria-label": tr`Bỏ ${k.name}`, onclick: act(async () => { await api("knowledge/remove", { name: k.name }); await refresh(); }) }, tr`Bỏ`)))),
      h("form", { cls: "card", onsubmit: save(["skills"], () => ({ skills: skills.value })) }, h("label", {}, tr`Bạn phụ trách gì, để việc tới đúng người`, skills), h("div", { cls: "row" }, h("button", {}, tr`Lưu`))),
      adminManage?.length > 0 && h("section", { cls: "card stack" }, h("h2", {}, tr`Quản lý thành viên`), adminManage.map((m) => h("div", { cls: "row" }, h("span", { cls: "grow" }, h("b", {}, m.name), m.guest && h("span", { cls: "muted" }, ` · ${tr`web`}`)), h("button", { cls: "plain", onclick: () => resetMemberPassword(m) }, tr`Đặt lại mật khẩu`), h("button", { cls: "danger", onclick: () => deleteMemberDialog(m) }, tr`Xoá`)))),
      h("details", { cls: "card", open: moreOpen, ontoggle: (e) => { moreOpen = e.target.open; } }, h("summary", {}, tr`Thêm`),
        h("div", { cls: "row" }, h("button", { onclick: newCode }, tr`Vào từ máy khác`), h("button", { onclick: makeKey }, tr`Nối Claude trên máy`), me.agent.state === "dead" && h("button", { onclick: act(async () => { await api("agent/wake", {}); await refresh(); }) }, tr`Gọi agent dậy`), me.admin && h("button", { onclick: addMember }, tr`Thêm người`), h("button", { cls: "plain", onclick: () => logout() }, tr`Thoát`)),
        h("form", { cls: "stack", onsubmit: save(["limit", "slack"], () => ({ dailyLimit: Number(limit.value), slackId: slack.value.trim() })) }, h("label", {}, tr`Claude trên máy được chạy mấy lượt mỗi ngày (hôm nay đã chạy ${me.runsToday})`, limit), h("label", {}, tr`Id Slack để nhận tin khi trợ lí không làm được`, slack), h("div", { cls: "row" }, h("button", {}, tr`Lưu`)))))))];
}

async function upload(files) {
  let masked = 0;
  for (const f of files) if ((await api("knowledge", { name: f.name, text: await f.text() })).masked) masked++;
  await refresh();
  toast(masked ? tr`Đã thêm. Có chỗ giống mật khẩu hoặc khoá nên đã che đi.` : tr`Đã thêm tài liệu`);
}

function newCode() {
  openDialog(tr`Vào từ máy khác`, h("p", {}, state.me.hasCode ? tr`Tạo link riêng mới thì link cũ thôi dùng được.` : tr`Tạo link riêng để mở Deskby bằng tên bạn ở máy hoặc trình duyệt khác.`), tr`Tạo link riêng`, async () => {
    const { code } = await api("code", {});
    openDialog(tr`Link riêng của bạn`, [h("p", {}, tr`Ai có link này là vào được bằng tên bạn, đừng gửi cho người khác. Link chỉ hiện một lần.`), h("pre", {}, `${location.origin}/#vao-${code}`)], "", null);
    return false;
  });
}

function addMember() {
  const id = h("input", { required: true, pattern: "[a-z0-9_]{2,32}", placeholder: "cuong" });
  const name = h("input", { required: true });
  const skills = h("input", {});
  openDialog(tr`Thêm người`, [h("label", {}, tr`Mã, dùng để gọi agent`, id), h("label", {}, tr`Họ tên`, name), h("label", {}, tr`Phụ trách gì`, skills)], tr`Thêm người`, async () => {
    const { code } = await api("members", { id: id.value, name: name.value, skills: skills.value });
    openDialog(tr`Link vào`, [h("p", {}, tr`Gửi riêng link này cho ${name.value}, bấm là vào. Link chỉ hiện một lần.`), h("pre", {}, `${location.origin}/#vao-${code}`)], "", null);
    return false;
  });
}

// ---- Cập nhật ----

async function open(key) {
  page = key;
  showPanel = typeof key === "number" && window.innerWidth >= 1280;
  showSearch = false;
  searchQuery = "";
  searchResults = [];
  history.replaceState(null, "", typeof key === "number" ? `#phong-${key}` : "#");
  room = null;
  if (key === "inbox") loadAround();
  await refresh();
  document.querySelector(".shell")?.classList.add("open");
}

let pending = null;
let again = false;
function refresh() {
  if (pending) { again = true; return pending; }
  pending = (async () => {
    do {
      again = false;
      const target = page;
      const prevRooms = state ? new Set(state.rooms.map((r) => r.id)) : null;
      const [nextState, nextRoom] = await Promise.all([api("state"), typeof target === "number" ? api(`rooms/${target}`).catch(() => null) : null]);
      state = nextState;
      let autoOpen = null;
      if (prevRooms) {
        const added = state.rooms.find((r) => !prevRooms.has(r.id));
        if (added) {
          toast(tr`Bạn đã được duyệt vào phòng "${added.name}"`);
          if (page === "inbox" && !state.inbox.length && !state.asks.length) autoOpen = added.id;
        }
      }
      const joined = new Set(state.rooms.map((r) => r.id));
      around = around.filter((r) => !joined.has(r.id));
      if (autoOpen !== null) {
        page = autoOpen;
        history.replaceState(null, "", `#phong-${autoOpen}`);
        again = true;
        continue;
      }
      if (target !== page) { again = true; continue; }
      room = nextRoom;
      if (typeof page === "number" && !room) page = "inbox";
      if (room) {
        const lastId = room.messages.at(-1)?.id ?? 0;
        seen.set(room.id, lastId);
        localStorage.setItem("office-seen", JSON.stringify([...seen]));
        if (lastId > (room.readId ?? 0) && !document.hidden) {
          room.readId = lastId;
          api(`rooms/${room.id}/read`, { messageId: lastId }).catch(() => {});
        }
      }
    } while (again);
    watchNew();
    render();
    if (page === "inbox") loadAround();
    syncPendingPoll();
  })().finally(() => { pending = null; });
  return pending;
}

async function listen() {
  const { signal } = (stream = new AbortController());
  while (!signal.aborted) {
    try {
      const res = await fetch("/api/events", { credentials: "same-origin", headers: { "x-deskby-client": "web", ...(token && { authorization: `Bearer ${token}` }) }, signal });
      if (res.status === 401) return logout(false);
      offline = false;
      await refresh();
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (decoder.decode(value, { stream: true }).includes("data:")) refresh().catch(() => {});
      }
    } catch { /* máy chủ tắt hoặc mất mạng, thử lại */ }
    if (signal.aborted) break;
    offline = true;
    render();
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function boot({ silent401 = false } = {}) {
  redraw = render;
  const match = /^#phong-(\d+)$/.exec(location.hash);
  page = match ? Number(match[1]) : "inbox";
  const [nextState, nextRoom] = await Promise.all([api("state", undefined, { silent401 }), typeof page === "number" ? api(`rooms/${page}`, undefined, { silent401 }).catch(() => null) : null]);
  state = nextState;
  room = nextRoom;
  if (typeof page === "number" && !room) page = "inbox";
  // Màn rộng mà không có gì chờ thì mở luôn phòng vừa có tin, đỡ một màn trống.
  if (page === "inbox" && !state.inbox.length && !state.asks.length && window.innerWidth > 760) {
    const latest = state.rooms.filter((r) => !r.closed && r.last).sort((a, b) => b.lastId - a.lastId)[0];
    if (latest) { listen(); return open(latest.id); }
  }
  watchNew();
  render();
  listen();
  if (page === "inbox") loadAround();
}

const invitation = /^#(moi_[\w-]+|moi-[\w-]+)$/.exec(location.hash)?.[1].replace(/^moi-/, "");
const personal = /^#vao-([\w-]+)$/.exec(location.hash)?.[1];
if (personal) {
  history.replaceState(null, "", "#"); // Không để link riêng nằm lại trên thanh địa chỉ.
  (personal.startsWith("phien_") ? Promise.resolve({ token: personal }) : api("login", { code: personal }))
    .then((r) => {
      if (personal.startsWith("phien_")) { token = r.token; sessionStorage.setItem("office-token", token); }
      else { token = null; sessionStorage.removeItem("office-token"); localStorage.removeItem("office-token"); }
      return boot();
    })
    .catch((error) => { toast(error.message); showLogin(); });
} else if (invitation) showInvite(invitation).catch((error) => toast(error.message));
else boot({ silent401: true }).catch(() => showLogin());
