import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIRST_SERVER } from "../shared/server.ts";
import type { AgentEngine, AgentMode, DirectoryRoom, InboxItem, Lesson, LocalAgent, Message, OfficeState, Room, View, Work } from "../shared/office";
import { Builder } from "./builder.mjs";
import { readJson, writeJson } from "./json-file.ts";
import { readEvents } from "./sse.mjs";
import { runStation, shareKnowledge } from "./station.mjs";
import { tr, trText } from "../shared/text.ts";

type Config = { url: string; token: string; stationKey: string; agent: { on: boolean; engine: AgentEngine; repo: string; hidden: string[]; mode: AgentMode; repos: string[] }; muted: number[]; lessons: Lesson[]; ask?: { url: string; token: string; room: string } | null };
export type Notice = { title: string; body: string; key: string; roomId: number; room: string };
type Options = { dataDir: string; notify?: (notice: Notice) => void; log?: (text: string) => void; engine?: string; askMs?: number };

type Plan = { repo: string; plan: string; situation: string; approved: boolean };
/** Cách sửa đã đề xuất, lời đồng ý và các bản sửa. Giữ trên máy này, không gửi server. */
type Code = { plans: Record<string, Plan>; works: Work[] };
const EMPTY: Config = { url: "", token: "", stationKey: "", agent: { on: false, engine: "claude", repo: "", hidden: [], mode: "read", repos: [] }, muted: [], lessons: [] };
const MAX_LESSONS = 200;
const MOVE_RETRY = 5 * 60_000;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((done) => {
  const timer = setTimeout(done, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); done(); }, { once: true });
});

/** Tách địa chỉ server và mã từ thứ người dùng dán vào. */
export function parseLink(text: string, current = ""): { url: string; invite?: string; code?: string } {
  const at = text.trim();
  const hash = at.indexOf("#");
  const url = /^https?:\/\//i.test(at) ? new URL(at).origin : current;
  const key = (hash >= 0 ? at.slice(hash + 1) : at).replace(/^(moi|vao)-/, "");
  if (!url) throw new Error("Dán cả link, gồm địa chỉ server Deskby");
  if (/^moi_[\w-]+$/.test(key)) return { url, invite: key };
  if (/^nguoi_[\w-]+$/.test(key)) return { url, code: key };
  throw new Error("Link này không phải link mời hay link riêng của Deskby");
}

/** Ai mở được địa chỉ này: chỉ máy này, mạng nội bộ, hay mọi nơi. */
export function reachOf(url: string): View["reach"] {
  const host = /^https?:\/\/([^/:]+)/.exec(url)?.[1] ?? "localhost";
  if (/^(127\.|localhost$)/.test(host)) return "machine";
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ? "lan" : "all";
}

/** Nối một máy với server Office: đăng nhập, nghe tin mới, và chạy agent của chủ khi có việc. */
export class OfficeLink {
  private readonly options: Options;
  private config: Config;
  private readonly file: string;
  private readonly codeFile: string;
  private readonly code: Code;
  private readonly watchers = new Set<(roomId: number | null) => void>();
  private life = new AbortController();
  private station: AbortController | null = null;
  private status: View["status"] = "unset";
  private movedAt = 0;
  private askTimer: ReturnType<typeof setTimeout> | null = null;
  private stationStatus: LocalAgent["status"] = "off";
  private seen: { talk: Map<number, number>; inbox: Set<number>; asks: Set<number> } | null = null;

  constructor(options: Options) {
    this.options = options;
    mkdirSync(options.dataDir, { recursive: true });
    this.file = join(options.dataDir, "office.json");
    try {
      const saved = JSON.parse(readFileSync(this.file, "utf8"));
      this.config = { ...EMPTY, ...saved, agent: { ...EMPTY.agent, ...saved.agent } };
    } catch { this.config = structuredClone(EMPTY); }
    this.codeFile = join(options.dataDir, "sua-code.json");
    this.code = readJson<Code>(this.codeFile, { plans: {}, works: [] });
  }

  start(): void {
    this.watchAsk();
    if (!this.config.token) return;
    this.status = "connecting";
    void this.listen(this.life.signal);
    this.startStation();
  }

  stop(): void {
    if (this.askTimer) clearTimeout(this.askTimer);
    this.life.abort();
    this.station?.abort();
    this.watchers.clear();
  }

  watch(fn: (roomId: number | null) => void): () => void {
    this.watchers.add(fn);
    return () => { this.watchers.delete(fn); };
  }

  async view(): Promise<View> {
    let state: OfficeState | null = null;
    if (this.config.token && this.status !== "denied") try { state = await this.request<OfficeState>("/api/state"); } catch { /* trạng thái nối nói lên lí do */ }
    return {
      status: this.status, url: this.config.url, state, muted: this.config.muted, reach: reachOf(state?.url ?? this.config.url), waiting: this.config.ask ? { room: this.config.ask.room } : null,
      agent: { ...this.config.agent, status: this.stationStatus, lessons: this.config.lessons, works: this.code.works },
    };
  }

  room(roomId: number): Promise<Room> {
    return this.request<Room>(`/api/rooms/${roomId}`);
  }

  searchRoom(roomId: number, q: string): Promise<{ messages: Message[] }> {
    return this.request<{ messages: Message[] }>(`/api/rooms/${roomId}/search?q=${encodeURIComponent(q)}`);
  }

  async readFile(roomId: number, fileId: string): Promise<string> {
    const res = await this.raw(`/api/rooms/${roomId}/files/${encodeURIComponent(fileId)}`);
    if (!res.ok) throw new Error("Không thấy ảnh này");
    const mime = res.headers.get("content-type")?.split(";")[0]?.trim() || "image/png";
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${mime};base64,${buf.toString("base64")}`;
  }

  /** Phòng thấy được mà chưa ở trong. Chưa vào Office lần nào thì hỏi server mặc định. */
  async directory(): Promise<{ rooms: DirectoryRoom[] }> {
    const { rooms } = await call<{ rooms: DirectoryRoom[] }>(this.config.url || FIRST_SERVER, this.config.token, "/api/directory");
    return { rooms };
  }

  async askIn(roomId: number, room: string, name: string, note: string): Promise<void> {
    const url = this.config.url || FIRST_SERVER;
    const { token } = await call<{ token?: string }>(url, this.config.token, "/api/ask", { roomId, name, note });
    if (token) this.save({ ...this.config, ask: { url, token, room } });
    this.watchAsk();
    this.emit(null);
  }

  cancelAsk(): void {
    this.save({ ...this.config, ask: null });
    this.watchAsk();
    this.emit(null);
  }

  /** Người chưa có tài khoản: hỏi kết quả đều đặn, được duyệt thì nhận phiên và vào luôn. */
  private watchAsk(): void {
    if (this.askTimer) clearTimeout(this.askTimer);
    this.askTimer = null;
    const { ask } = this.config;
    if (!ask) return;
    this.askTimer = setTimeout(() => {
      call<{ status: string; token?: string; roomId?: number }>(ask.url, "", "/api/ask/status", { token: ask.token }).then((r) => {
        if (this.config.ask?.token !== ask.token) return;
        if (r.status === "wait") { this.watchAsk(); return; }
        if (r.status === "yes" && r.token) {
          this.save({ ...this.config, ask: null, url: ask.url, token: r.token, stationKey: "", muted: [] });
          this.restart();
          this.options.notify?.({ title: tr`Bạn đã được vào "${ask.room}"`, body: tr`Chủ phòng vừa đồng ý.`, key: `vao-${r.roomId}`, roomId: r.roomId ?? 0, room: ask.room });
        } else {
          this.save({ ...this.config, ask: null });
          this.options.notify?.({ title: tr`Chưa vào được "${ask.room}"`, body: tr`Chủ phòng chưa đồng ý.`, key: `tuchoi-${Date.now()}`, roomId: 0, room: "" });
        }
        this.emit(null);
      }, (error: Error) => {
        if (/hết hạn/.test(error.message) && this.config.ask?.token === ask.token) this.cancelAsk();
        else this.watchAsk();
      });
    }, this.options.askMs ?? 10_000);
    (this.askTimer as { unref?: () => void }).unref?.();
  }

  async connect(link: string, name: string): Promise<number | null> {
    const { url, invite, code } = parseLink(link, this.config.url);
    // Phiên cũ chỉ được gửi về đúng server đã cấp nó.
    const token = url === this.config.url ? this.config.token : "";
    const result = invite
      ? await call<{ token?: string; roomId: number }>(url, token, "/api/invite", { token: invite, join: true, name })
      : await call<{ token: string; roomId?: number }>(url, "", "/api/login", { code });
    if (result.token) {
      this.save({ ...this.config, url, token: result.token, stationKey: "", muted: url === this.config.url ? this.config.muted : [] });
      this.restart();
      if (this.config.agent.on) await this.saveAgent(this.config.agent);
    }
    this.emit(null);
    return result.roomId ?? null;
  }

  async saveAgent(input: Pick<Config["agent"], "on" | "repo" | "hidden"> & Partial<Config["agent"]>): Promise<void> {
    const agent = { ...EMPTY.agent, ...input };
    if (agent.on) {
      if (!agent.repo || !statSync(agent.repo, { throwIfNoEntry: false })?.isDirectory()) throw new Error("Không thấy folder tri thức này trên máy");
      shareKnowledge(agent.repo, ["."], this.workdir, agent.hidden); // Sai mục cần giấu thì báo ngay lúc lưu.
      if (agent.mode !== "read") {
        if (!agent.repos.length) throw new Error("Chọn ít nhất một repo agent được sửa");
        await this.builder.check(agent.repos);
      }
    }
    let { stationKey } = this.config;
    if (agent.on && !stationKey) stationKey = (await this.request<{ key: string }>("/api/agent/key", {})).key;
    this.save({ ...this.config, stationKey, agent });
    this.startStation();
    this.emit(null);
  }

  /** Chủ quyết một việc; `remember` thì agent nhớ câu trả lời này cho những lần hỏi sau, ở mọi phòng. */
  async decide(jobId: number, action: string, text: string, remember: boolean): Promise<void> {
    if (action === "build") {
      const plan = this.code.plans[jobId];
      if (!plan) throw new Error("Máy này không còn giữ cách sửa của việc này, bấm Agent làm lại");
      plan.approved = true;
      this.saveCode();
    }
    let item: InboxItem | undefined;
    if (remember) item = (await this.request<OfficeState>("/api/state")).inbox.find((i) => i.id === jobId);
    await this.request(`/api/jobs/${jobId}/decide`, { action, text });
    const answer = action === "approve" ? item?.suggestion : action === "reply" ? text : null;
    if (item && answer?.trim()) this.save({ ...this.config, lessons: [...this.config.lessons, { question: item.text, answer: answer.trim() }].slice(-MAX_LESSONS) });
    this.emit(null);
  }

  work(jobId: number): Work {
    const work = this.code.works.find((w) => w.jobId === jobId);
    if (!work) throw new Error("Không còn bản sửa này");
    return work;
  }

  /** Bỏ một bản sửa: xoá nhánh và thư mục do agent tạo ra. */
  async dropWork(jobId: number): Promise<void> {
    await this.builder.drop(this.work(jobId));
    this.code.works = this.code.works.filter((w) => w.jobId !== jobId);
    this.saveCode();
    this.emit(null);
  }

  private get builder(): Builder { return new Builder({ dir: `${this.workdir}-ma` }); }
  private saveCode(): void { writeJson(this.codeFile, this.code); }

  forget(index: number): void {
    this.save({ ...this.config, lessons: this.config.lessons.filter((_, i) => i !== index) });
    this.emit(null);
  }

  mute(roomId: number, muted: boolean): void {
    const rest = this.config.muted.filter((id) => id !== roomId);
    this.save({ ...this.config, muted: muted ? [...rest, roomId] : rest });
    this.emit(null);
  }

  request<T>(path: string, body?: unknown): Promise<T> {
    return call<T>(this.config.url, this.config.token, path, body);
  }

  /** Tải thô, cho file lớn: không giới hạn thời gian và không đọc thành JSON. */
  raw(path: string): Promise<Response> {
    if (!this.config.token) return Promise.reject(new Error("Chưa vào Deskby"));
    return fetch(this.config.url + path, { headers: { authorization: `Bearer ${this.config.token}` } });
  }

  get url(): string { return this.config.url; }
  private get workdir(): string { return join(this.options.dataDir, "tri-thuc"); }

  private save(config: Config): void {
    this.config = config;
    writeFileSync(`${this.file}.tmp`, JSON.stringify(config, null, 1), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }

  private restart(): void {
    this.life.abort();
    this.life = new AbortController();
    this.seen = null;
    this.start();
  }

  private emit(roomId: number | null): void {
    for (const fn of this.watchers) fn(roomId);
  }

  private setStatus(status: View["status"]): void {
    if (this.status === status) return;
    this.status = status;
    this.emit(null);
  }

  private async listen(signal: AbortSignal): Promise<void> {
    for (let wait = 1000; !signal.aborted; wait = Math.min(wait * 2, 15000)) {
      try {
        const res = await fetch(`${this.config.url}/api/events`, { headers: { authorization: `Bearer ${this.config.token}` }, signal });
        if (res.status === 401) return this.setStatus("denied");
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        wait = 1000;
        this.setStatus("online");
        await this.announce();
        for await (const event of readEvents(res.body) as AsyncIterable<{ roomId: number | null }>) {
          this.emit(event.roomId ?? null);
          await this.announce();
        }
      } catch (error) {
        if (signal.aborted) return;
        this.options.log?.(`Mất kết nối Deskby: ${(error as Error).message}`);
      }
      this.setStatus("offline");
      await sleep(wait, signal);
    }
  }

  /** Server báo đã có địa chỉ khác (đổi tên miền, qua tunnel): thử vào đó bằng phiên đang có, được thì chuyển hẳn. */
  private async follow(state: OfficeState): Promise<boolean> {
    const { url, token } = this.config;
    if (!state.url || state.url === url || Date.now() - this.movedAt < MOVE_RETRY) return false;
    if (url.startsWith("https:") && !state.url.startsWith("https:")) return false; // không đưa phiên sang đường không mã hoá
    this.movedAt = Date.now();
    const there = await call<OfficeState>(state.url, token, "/api/state").catch(() => null);
    if (there?.me.id !== state.me.id || this.config.url !== url) return false;
    this.options.log?.(`Deskby chuyển sang ${state.url}`);
    this.save({ ...this.config, url: state.url });
    this.restart();
    return true;
  }

  /** So với lần trước để biết tin nào mới mà báo. Lần đầu chỉ ghi nhớ, không báo dồn. */
  private async announce(): Promise<void> {
    const state = await this.request<OfficeState>("/api/state");
    if (await this.follow(state)) return;
    if (!this.options.notify) return;
    const first = !this.seen;
    const seen = (this.seen ??= { talk: new Map(), inbox: new Set(), asks: new Set() });
    for (const room of state.rooms) {
      const { last } = room;
      if (!last || last.id <= (seen.talk.get(room.id) ?? 0)) continue;
      seen.talk.set(room.id, last.id);
      if (first || last.memberId === state.me.id || this.config.muted.includes(room.id)) continue;
      this.options.notify({ title: room.name, body: `${last.role === "agent" ? tr`Agent của ${last.name}` : last.name}: ${last.role === "system" ? trText(last.text) : last.text}`, key: `tin-${last.id}`, roomId: room.id, room: room.name });
    }
    for (const a of state.asks ?? []) {
      if (seen.asks.has(a.id)) continue;
      seen.asks.add(a.id);
      if (!first) this.options.notify({ title: tr`${a.name} xin vào phòng`, body: `"${a.room}"${a.note ? `: ${a.note}` : ""}`, key: `xin-${a.id}`, roomId: 0, room: "moi" });
    }
    for (const item of state.inbox) {
      if (seen.inbox.has(item.id)) continue;
      seen.inbox.add(item.id);
      if (!first) this.options.notify({ title: tr`${item.requester} cần bạn quyết`, body: item.situation || item.text, key: `viec-${item.id}`, roomId: item.room_id, room: item.room });
    }
  }

  private startStation(): void {
    this.station?.abort();
    this.station = null;
    this.stationStatus = "off";
    const { agent, stationKey, url } = this.config;
    if (!agent.on || !stationKey) return;
    const stop = new AbortController();
    this.station = stop;
    this.stationStatus = "offline";
    // Agent chỉ thấy bản chép đã bỏ phần giấu và khoá. Sửa mã thì theo chế độ chủ chọn, luôn trên nhánh riêng.
    const config = { office: url, key: stationKey, engine: this.options.engine ?? agent.engine ?? "claude", repo: agent.repo, share: ["."], hidden: agent.hidden, folders: [], whole: true, timeoutSec: 300, mode: agent.mode, repos: agent.repos,
      code: {
        propose: (jobId: number, plan: Omit<Plan, "approved">) => { this.code.plans[jobId] = { ...plan, approved: false }; this.saveCode(); },
        approved: (jobId: number) => (this.code.plans[jobId]?.approved ? this.code.plans[jobId] : null),
        done: (work: Work) => {
          delete this.code.plans[work.jobId];
          this.code.works = [work, ...this.code.works.filter((w) => w.jobId !== work.jobId)];
          this.saveCode();
          this.emit(null);
          this.options.notify?.({ title: `Agent vừa sửa ${work.name}`, body: work.summary, key: `sua-${work.jobId}-${work.at}`, roomId: 0, room: "" });
        },
      },
      lessons: () => this.config.lessons.map((l) => `## ${l.question}\n\n${l.answer}\n`).join("\n"),
    };
    void runStation(config, {
      signal: stop.signal, workdir: this.workdir, log: this.options.log,
      onStatus: (status: LocalAgent["status"]) => { if (this.station === stop) { this.stationStatus = status; this.emit(null); } },
    }).catch((error: Error) => this.options.log?.(`Agent dừng: ${error.message}`));
  }
}

async function call<T>(url: string, token: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url + path, {
      method: body === undefined ? "GET" : "POST", signal: (AbortSignal as unknown as { timeout(ms: number): AbortSignal }).timeout(15000),
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch { throw new Error("Không nối được server Deskby"); }
  const data = await res.json().catch(() => ({})) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Server Deskby trả lỗi ${res.status}`);
  return data as T;
}
