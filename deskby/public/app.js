import { language, setLanguage, tr, trText } from "./chu.js";

const app = document.getElementById("app");
const dialog = document.getElementById("dialog");
const toastBox = document.getElementById("toast");

// Mỗi thẻ trình duyệt là một phiên riêng, nên mở hai thẻ đóng hai vai được.
let token = sessionStorage.getItem("office-token") ?? localStorage.getItem("office-token");
let state = null;
let room = null;
let page = "inbox"; // "inbox", "agent" hoặc số phòng
let showPanel = false;
let stream = null;
let offline = false;
let moreOpen = false;
let known = null; // Tin và việc đã biết, để chỉ báo cái mới.
const drafts = new Map();
const seen = new Map(JSON.parse(localStorage.getItem("office-seen") ?? "[]"));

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
/** Phòng thấy được mà chưa ở trong, tải lại khi mở mục Chờ bạn quyết. */
const findRooms = () => (around.length ? [h("article", { cls: "card stack" }, h("h3", {}, tr`Phòng bạn có thể xin vào`), roomRows(around, () => loadAround()))] : []);
const loadAround = () => api("directory").then((d) => { const next = JSON.stringify(d.rooms); if (next !== JSON.stringify(around)) { around = d.rooms; render(); } }).catch(() => {});

async function api(path, body) {
  const res = await fetch(`/api/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "login") { logout(); throw new Error(tr`Bạn cần đăng nhập lại`); }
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
const person = (id) => state.members.find((m) => m.id === id);
/** Lí do agent nghỉ, ghép vào giữa câu; tên riêng thì giữ chữ hoa. */
const why = (reason) => { const s = trText(reason ?? ""); return /^(Claude|ChatGPT|Codex|Gemini|Google|Antigravity)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1); };
const initials = (name = "?") => name.trim().split(/\s+/).slice(-2).map((w) => w[0]).join("").toUpperCase();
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

const roomRows = (rooms, onDone) => rooms.map((r) => h("div", { cls: "row" }, h("span", { cls: "grow" }, h("b", {}, r.name), h("br"), h("span", { cls: "muted" }, tr`${r.by}, ${r.people} người, ${r.near ? tr`cùng mạng với bạn` : tr`công khai`}`)), r.asked ? h("span", { cls: "muted" }, tr`Chờ duyệt`) : h("button", { onclick: () => askDialog(r, onDone) }, tr`Xin vào`)));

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
    token = r.token;
    sessionStorage.setItem("office-token", token);
    localStorage.setItem("office-token", token);
    localStorage.removeItem("office-ask");
    history.replaceState(null, "", `#phong-${r.roomId}`);
    await boot();
  };
  check();
}

function askCards() {
  return state.asks.map((a) => {
    const answer = (accept) => act(async () => { await api(`asks/${a.id}`, { accept }); await refresh(); });
    return h("article", { cls: "card" }, h("h2", {}, tr`${a.name} xin vào "${a.room}"`), h("p", { cls: "muted" }, `${a.near ? tr`Cùng mạng với bạn, tên do họ tự khai.` : tr`Từ mạng khác, tên do họ tự khai.`} ${time(a.created)}`), a.note && h("p", {}, a.note),
      h("div", { cls: "row" }, h("button", { cls: "main", onclick: answer(true) }, tr`Cho vào`), h("button", { cls: "plain", onclick: answer(false) }, tr`Từ chối`)));
  });
}

// ---- Đăng nhập ----

function logout() {
  sessionStorage.removeItem("office-token");
  localStorage.removeItem("office-token");
  token = null;
  known = null;
  stream?.abort();
  stream = null;
  showLogin();
}

async function showLogin() {
  redraw = showLogin;
  const ask = JSON.parse(localStorage.getItem("office-ask") ?? "null");
  if (ask) return waitForAnswer(ask);
  const found = await api("directory").catch(() => ({ rooms: [] }));
  const { demo } = await fetch("/api/login").then((r) => r.json()).catch(() => ({}));
  const enter = async (body) => {
    ({ token } = await api("login", body));
    sessionStorage.setItem("office-token", token);
    if (!body.demo) localStorage.setItem("office-token", token);
    await boot();
  };
  const back = sessionStorage.getItem("office-invite");
  const code = h("input", { type: "password", autocomplete: "current-password", required: true });
  app.replaceChildren(h("main", { cls: "login" }, h("section", { cls: "card" },
    h("h1", {}, "Deskby"),
    demo?.length
      ? [h("p", { cls: "muted" }, tr`Bản thử với agent giả. Mở hai thẻ trình duyệt để đóng hai vai.`), h("div", { cls: "stack" }, demo.map((m) => h("button", { onclick: act(() => enter({ demo: m.id })) }, tr`Vào vai ${m.name}`)))]
      : h("form", { cls: "stack", onsubmit: act(() => enter({ code: code.value.trim().replace(/^.*#vao-/, "") })) }, h("p", { cls: "muted" }, tr`Người mới thì bấm link mời của đồng nghiệp là vào, không cần gì thêm.`), h("label", {}, tr`Dán link riêng của bạn`, code), h("button", { cls: "main" }, tr`Vào Deskby`)),
    !demo?.length && found.rooms.length > 0 && h("div", { cls: "stack" }, h("h3", {}, tr`Hoặc xin vào một phòng`), roomRows(found.rooms, showLogin)),
    back && h("button", { cls: "plain", onclick: () => { location.hash = back; location.reload(); } }, tr`Quay lại link mời`), languageButton())));
}

async function showInvite(invite) {
  redraw = () => showInvite(invite);
  const look = await api("invite", { token: invite }).catch((error) => ({ error: error.message }));
  const card = (...body) => app.replaceChildren(h("main", { cls: "login" }, h("section", { cls: "card" }, body, languageButton())));
  const leave = () => { sessionStorage.removeItem("office-invite"); location.hash = ""; location.reload(); };
  if (look.error) return card(h("h1", {}, tr`Không vào được phòng`), h("p", {}, look.error), h("button", { onclick: leave }, tr`Về Deskby`));
  const known = token && await api("state").catch(() => null);
  const name = h("input", { required: true, maxlength: 60, autocomplete: "name", placeholder: tr`Ví dụ: Lê Văn Bình` });
  const join = act(async () => {
    const result = await api("invite", { token: invite, join: true, name: name.value });
    if (result.token) {
      token = result.token;
      sessionStorage.setItem("office-token", token);
      localStorage.setItem("office-token", token);
    }
    sessionStorage.removeItem("office-invite");
    history.replaceState(null, "", `#phong-${result.roomId}`);
    await boot();
  });
  card(h("p", { cls: "muted" }, tr`${look.by} mời bạn vào phòng`), h("h1", {}, look.room),
    h("form", { cls: "stack", onsubmit: join }, known ? h("p", {}, tr`Bạn vào bằng tên ${known.me.name}.`) : h("label", {}, tr`Tên của bạn`, name), look.assistant && h("p", { cls: "muted" }, tr`Trợ lí của bạn vào cùng, tắt được bất cứ lúc nào.`), h("button", { cls: "main" }, tr`Vào phòng`)),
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
  const link = (key, title, sub, extra) => h("button", { cls: "item", "aria-current": String(page === key), onclick: () => open(key) }, h("span", { cls: "grow" }, h("b", {}, title), sub && h("span", { cls: "muted" }, sub)), extra);
  const rooms = (list) => list.map((r) => link(r.id, r.name, (r.last?.role === "system" ? trText(r.last.text) : r.last?.text) ?? tr`Chưa có tin`, r.id !== page && r.lastId > (seen.get(r.id) ?? 0) && h("span", { cls: "new", title: tr`Có tin mới` })));
  const active = state.rooms.filter((r) => !r.closed);
  const closed = state.rooms.filter((r) => r.closed);
  return h("aside", { cls: "side" },
    h("header", {}, h("h1", {}, "Deskby"), h("button", { onclick: newRoom }, tr`Tạo phòng`)),
    h("nav", { "aria-label": tr`Phòng` },
      link("inbox", tr`Chờ bạn quyết`, null, state.inbox.length + state.asks.length > 0 && h("span", { cls: "count" }, String(state.inbox.length + state.asks.length))),
      h("h3", {}, tr`Phòng`), active.length ? rooms(active) : h("p", { cls: "muted item" }, tr`Chưa có phòng nào`),
      closed.length > 0 && [h("h3", {}, tr`Đã đóng`), rooms(closed)]),
    notifyRow(),
    h("button", { cls: "me", onclick: () => open("agent") }, h("b", {}, state.me.name), h("br"), agentLine(state.me.agent)), languageButton("plain lang"));
}

const backButton = () => h("button", { cls: "plain back", onclick: () => { document.querySelector(".shell").classList.remove("open"); } }, tr`‹ Phòng`);

function render() {
  if (!state) return;
  const old = document.activeElement?.dataset?.keep;
  const caret = old && [document.activeElement.selectionStart, document.activeElement.selectionEnd];
  const feed = document.querySelector(".feed");
  const stick = !feed || feed.dataset.page !== String(page) || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
  const top = feed?.scrollTop;
  const wasOpen = document.querySelector(".shell.open") || page !== "inbox";
  const [main, panel] = page === "inbox" ? inboxPage() : page === "agent" ? agentPage() : room ? roomPage() : [h("section", { cls: "main-col" }), null];
  app.replaceChildren(...[h("div", { cls: `shell${wasOpen ? " open" : ""}${showPanel ? " show-panel" : ""}` }, sideBar(), main, panel ?? h("aside", { cls: "panel" }, noticeList())),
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

function withMentions(text) {
  return text.split(/(@agent-[a-z0-9_]+)/gi).map((part, i) => (i % 2 ? h("span", { cls: "at" }, part) : part));
}

function roomPage() {
  const mine = room.members.find((m) => m.id === state.me.id);
  const agents = room.members.filter((m) => m.agentJoined);
  const key = `chat-${room.id}`;
  const box = field(key, "textarea", {
    rows: 1, "aria-label": tr`Tin nhắn`, placeholder: agents.length > 1 && !state.coordinator ? tr`Gọi tên agent bên trên để giao việc` : agents.length ? tr`Nhắn vào phòng, agent phù hợp sẽ nhận việc` : tr`Nhắn vào phòng`,
    onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } },
  });
  const send = act(async () => {
    const text = box.value.trim();
    if (!text) return;
    await api(`rooms/${room.id}/messages`, { text });
    drafts.delete(key);
    await refresh();
    document.querySelector(`[data-keep="${key}"]`)?.focus();
  });
  const messages = room.messages.map((m) => m.role === "system"
    ? h("p", { cls: `sys${/đã chết|chưa làm được|Chưa chuyển|gặp lỗi/.test(m.text) ? " bad" : /quyết|Chưa rõ|dừng ở đây/.test(m.text) ? " warn" : ""}` }, trText(m.text))
    : h("article", { cls: `msg ${m.role}` }, h("span", { cls: "face", "aria-hidden": "true" }, initials(m.name)),
      h("div", {}, h("p", { cls: "who" }, h("b", {}, m.role === "agent" ? tr`Agent của ${m.name}` : m.name), ` ${time(m.created)}`), h("p", { cls: "text" }, withMentions(m.text)))));
  const live = room.jobs.filter((j) => ["web", "running", "queued"].includes(j.status)).reverse().map((j) => h("p", { cls: "sys working" }, j.status === "queued" ? tr`Agent của ${person(j.owner_id).name} đang chờ tới lượt` : tr`Agent của ${person(j.owner_id).name} đang làm`));
  const main = h("section", { cls: "main-col" },
    h("header", {}, h("div", { cls: "row grow" }, backButton(), h("h1", {}, room.name), room.closed && h("span", { cls: "tag" }, tr`Đã đóng`)),
      h("button", { cls: "info", onclick: () => { showPanel = !showPanel; render(); } }, tr`Thành viên`)),
    h("div", { cls: "feed", role: "log" }, messages.length ? messages : h("div", { cls: "empty" }, h("h2", {}, tr`Phòng mới`), h("p", { cls: "muted" }, tr`Cho agent của bạn vào phòng, hoặc nhắn việc cần làm.`)), live),
    room.closed ? h("div", { cls: "composer row" }, h("span", { cls: "muted grow" }, tr`Phòng đã đóng, chỉ xem lại được.`), room.createdBy === state.me.id && h("button", { onclick: act(() => api(`rooms/${room.id}/closed`, { closed: false })) }, tr`Mở lại phòng`))
      : h("div", { cls: "composer" },
        agents.length > 0 && h("div", { cls: "row" }, h("span", { cls: "muted" }, tr`Gọi thẳng:`), agents.map((a) => h("button", { cls: "chip", type: "button", onclick: () => { box.value = `@agent-${a.id} ${box.value}`; drafts.set(key, box.value); box.focus(); } }, `@agent-${a.id}`))),
        h("form", { onsubmit: send }, box, h("button", { cls: "main" }, tr`Gửi`))));
  const panel = h("aside", { cls: "panel" },
    !room.closed && h("label", { cls: "check" }, h("input", { type: "checkbox", checked: mine.agentJoined, onchange: act((e) => api(`rooms/${room.id}/agent`, { joined: e.target.checked })) }), tr`Cho agent của tôi vào phòng`),
    h("section", { cls: "stack" }, h("h3", {}, tr`Trong phòng`), room.members.map((m) => {
      const p = person(m.id);
      return h("div", { cls: "person" }, h("b", {}, p.name), p.guest && h("span", { cls: "muted" }, tr`Vào bằng link, tên tự khai`), m.agentJoined ? agentLine(p.agent) : h("span", { cls: "muted" }, tr`Không cho agent vào`), p.skills && h("span", { cls: "muted" }, p.skills));
    })),
    !room.closed && room.createdBy === state.me.id && seenBy(room.visibility, act((e) => api(`rooms/${room.id}/visibility`, { visibility: e.target.value }))),
    !room.closed && h("div", { cls: "row" }, h("button", { cls: "main", onclick: act(inviteLink) }, tr`Mời bằng link`), room.members.length < state.members.length && h("button", { onclick: invite }, tr`Thêm người đã có`), h("button", { cls: "plain", onclick: act(() => api(`rooms/${room.id}/closed`, { closed: true })) }, tr`Đóng phòng`)));
  return [main, panel];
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

function newRoom() {
  const name = h("input", { required: true, maxlength: 120, placeholder: tr`Ví dụ: Lỗi trang đăng nhập` });
  let visibility = "lan";
  const people = pickPeople(state.members.filter((m) => m.id !== state.me.id));
  const mine = h("input", { type: "checkbox", checked: true });
  openDialog(tr`Tạo phòng`, [h("label", {}, tr`Tên phòng`, name), h("h3", {}, tr`Mời người liên quan`), people.el, h("label", { cls: "check" }, mine, tr`Cho agent của tôi vào luôn`), seenBy(visibility, (e) => { visibility = e.target.value; })], tr`Tạo phòng`, async () => {
    const { id } = await api("rooms", { name: name.value, memberIds: people.ids(), visibility });
    if (mine.checked) await api(`rooms/${id}/agent`, { joined: true });
    await open(id);
  });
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

function inboxPage() {
  const decide = (id, action, text) => act(async () => { await api(`jobs/${id}/decide`, { action, text: text?.() }); drafts.delete(`job-${id}`); await refresh(); });
  const jobs = state.inbox.map((j) => {
    const box = field(`job-${j.id}`, "textarea", { "aria-label": tr`Câu trả lời hoặc lời dặn agent`, placeholder: tr`Tự trả lời, hoặc dặn agent cách làm` });
    const value = () => box.value;
    const dead = j.status === "dead";
    return h("article", { cls: "card" },
      h("div", { cls: "row" }, h("span", { cls: `tag${dead ? " bad" : ""}` }, dead ? tr`Agent chưa làm: ${why(j.reason)}` : tr`Cần bạn quyết`), h("span", { cls: "muted" }, tr`${j.requester}, phòng ${j.room}, ${time(j.created)}`)),
      h("blockquote", {}, j.text),
      j.situation && h("p", {}, trText(j.situation)),
      j.suggestion && h("div", { cls: "stack" }, h("h3", {}, j.plan ? tr`Cách sửa agent đề xuất` : tr`Agent đề xuất trả lời`), h("p", { cls: "offer" }, j.suggestion)),
      box,
      h("div", { cls: "row" },
        j.suggestion && (j.plan ? h("span", { cls: "muted" }, tr`Mở phòng trong app Deskby để cho agent sửa.`) : h("button", { cls: "main", onclick: decide(j.id, "approve") }, tr`Gửi đề xuất`)),
        h("button", { cls: j.suggestion ? "" : "main", onclick: decide(j.id, "reply", value) }, tr`Gửi câu của tôi`),
        dead ? h("button", { onclick: decide(j.id, "retry", value) }, tr`Giao lại cho agent`) : h("button", { onclick: decide(j.id, "instruct", value) }, tr`Dặn agent làm`),
        h("button", { cls: "plain", onclick: () => open(j.room_id) }, tr`Mở phòng`),
        h("button", { cls: "plain", onclick: decide(j.id, "dismiss") }, tr`Bỏ qua`)));
  });
  const cards = [...askCards(), ...jobs];
  return [h("section", { cls: "main-col" }, h("header", {}, h("div", { cls: "row" }, backButton(), h("h1", {}, tr`Chờ bạn quyết`))),
    h("div", { cls: "feed" }, cards.length ? cards : h("div", { cls: "empty" }, h("h2", {}, tr`Không có gì chờ bạn`), h("p", { cls: "muted" }, state.me.doneToday ? tr`Hôm nay agent của bạn đã tự xong ${state.me.doneToday} việc.` : tr`Việc nào agent không tự quyết được sẽ hiện ở đây.`)), findRooms()))];
}

const noticeStates = () => ({ sending: tr`đang gửi`, sent: tr`đã gửi Slack`, simulated: tr`chưa nối Slack, chỉ ghi ở đây`, no_slack_id: tr`chưa có id Slack` });
function noticeList() {
  return h("section", { cls: "stack" }, h("h3", {}, tr`Tin báo cho bạn`), state.notices.length ? state.notices.map((n) => h("div", {}, h("p", { cls: "muted" }, `${time(n.created)}, ${noticeStates()[n.status] ?? tr`gửi Slack lỗi`}`), h("p", { cls: "text" }, trText(n.text.split("\n").filter((l) => !/^https?:/.test(l)).join("\n"))))) : h("p", { cls: "muted" }, tr`Chưa có tin nào.`));
}

// ---- Agent của tôi ----

function agentPage() {
  const me = state.me;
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
  return [h("section", { cls: "main-col" }, h("header", {}, h("div", { cls: "row" }, backButton(), h("h1", {}, tr`Trợ lí của tôi`))),
    h("div", { cls: "feed" },
      me.admin && !state.assistant && h("form", { cls: "card", onsubmit: act(async () => { await api("gemini", { key: gemini.value }); await refresh(); toast(tr`Đã bật trợ lí cho mọi người`); }) },
        h("h2", {}, tr`Bật trợ lí cho cả Deskby`), h("p", {}, tr`Dán một khoá Gemini là ai vào phòng cũng có trợ lí. Khoá chỉ lưu trên máy này, không ai khác thấy.`),
        gemini, h("p", { cls: "muted" }, tr`Khoá miễn phí thì Google được dùng nội dung gửi lên để cải thiện sản phẩm. Tài liệu nội bộ nên dùng khoá trả phí.`), h("div", { cls: "row" }, h("button", { cls: "main" }, tr`Bật trợ lí`))),
      h("section", { cls: "card" }, agentLine(me.agent), h("p", { cls: "muted" }, tr`Hôm nay đã tự xong ${me.doneToday} việc.`), h("label", { cls: "check" }, enabled, tr`Cho trợ lí nhận việc thay tôi`)),
      h("section", { cls: "card" }, h("h2", {}, tr`Tài liệu cho trợ lí`), h("p", { cls: "muted" }, tr`Trợ lí chỉ trả lời theo các file này, và ai hỏi cũng có thể biết nội dung. Chưa có file thì nó hỏi lại cho rõ rồi chuyển cho bạn.`), drop,
        me.knowledge.map((k) => h("div", { cls: "row" }, h("span", { cls: "grow file" }, k.name), h("span", { cls: "muted" }, tr`${Math.max(1, Math.round(k.size / 1000))} nghìn chữ cái`), h("button", { cls: "plain", "aria-label": tr`Bỏ ${k.name}`, onclick: act(async () => { await api("knowledge/remove", { name: k.name }); await refresh(); }) }, tr`Bỏ`)))),
      h("form", { cls: "card", onsubmit: save(["skills"], () => ({ skills: skills.value })) }, h("label", {}, tr`Bạn phụ trách gì, để việc tới đúng người`, skills), h("div", { cls: "row" }, h("button", {}, tr`Lưu`))),
      h("details", { cls: "card", open: moreOpen, ontoggle: (e) => { moreOpen = e.target.open; } }, h("summary", {}, tr`Thêm`),
        h("div", { cls: "row" }, h("button", { onclick: newCode }, tr`Vào từ máy khác`), h("button", { onclick: makeKey }, tr`Nối Claude trên máy`), me.agent.state === "dead" && h("button", { onclick: act(async () => { await api("agent/wake", {}); await refresh(); }) }, tr`Gọi agent dậy`), me.admin && h("button", { onclick: addMember }, tr`Thêm người`), h("button", { cls: "plain", onclick: logout }, tr`Thoát`)),
        h("form", { cls: "stack", onsubmit: save(["limit", "slack"], () => ({ dailyLimit: Number(limit.value), slackId: slack.value.trim() })) }, h("label", {}, tr`Claude trên máy được chạy mấy lượt mỗi ngày (hôm nay đã chạy ${me.runsToday})`, limit), h("label", {}, tr`Id Slack để nhận tin khi trợ lí không làm được`, slack), h("div", { cls: "row" }, h("button", {}, tr`Lưu`))))))];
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
  showPanel = false;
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
      const [nextState, nextRoom] = await Promise.all([api("state"), typeof target === "number" ? api(`rooms/${target}`).catch(() => null) : null]);
      state = nextState;
      if (target !== page) { again = true; continue; }
      room = nextRoom;
      if (typeof page === "number" && !room) page = "inbox";
      if (room) {
        seen.set(room.id, room.messages.at(-1)?.id ?? 0);
        localStorage.setItem("office-seen", JSON.stringify([...seen]));
      }
    } while (again);
    watchNew();
    render();
  })().finally(() => { pending = null; });
  return pending;
}

async function listen() {
  const { signal } = (stream = new AbortController());
  while (!signal.aborted) {
    try {
      const res = await fetch("/api/events", { headers: { authorization: `Bearer ${token}` }, signal });
      if (res.status === 401) return logout();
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

async function boot() {
  redraw = render;
  const match = /^#phong-(\d+)$/.exec(location.hash);
  page = match ? Number(match[1]) : "inbox";
  await refresh();
  listen();
  if (page === "inbox") loadAround();
}

const invitation = /^#(moi_[\w-]+|moi-[\w-]+)$/.exec(location.hash)?.[1].replace(/^moi-/, "");
const personal = /^#vao-([\w-]+)$/.exec(location.hash)?.[1];
if (personal) {
  history.replaceState(null, "", "#"); // Không để link riêng nằm lại trên thanh địa chỉ.
  (personal.startsWith("phien_") ? Promise.resolve({ token: personal }) : api("login", { code: personal }))
    .then((r) => { ({ token } = r); sessionStorage.setItem("office-token", token); localStorage.setItem("office-token", token); return boot(); })
    .catch((error) => { toast(error.message); showLogin(); });
} else if (invitation) showInvite(invitation).catch((error) => toast(error.message));
else if (token) boot().catch((error) => { if (token) toast(error.message); });
else showLogin();
