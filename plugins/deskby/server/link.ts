import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import type { AgentAccess, AgentEngine, AgentMode, Device, DeviceLook, DirectoryRoom, Found, InboxItem, Lesson, LocalAgent, Message, DeskbyState, Room, View, Work } from "../shared/deskby";
import { Builder } from "./builder.mjs";
import { loadDeviceKey, type DeviceKey } from "./device-key.ts";
import { cleanPath, drives, insidePath } from "./folders.ts";
import { getEngine } from "./engines.mjs";
import { listMcpServers } from "./mcp.mjs";
import { RunLog } from "./runs.ts";
import { readJson, writeJson } from "./json-file.ts";
import { readEvents } from "./sse.mjs";
import { runStation, shareKnowledge } from "./station.mjs";
import { tr, trText } from "../shared/text.ts";

type SavedServer = { token: string; stationKey?: string };
type Config = { url: string; token: string; stationKey: string; servers?: Record<string, SavedServer>; agent: { on: boolean; engine: AgentEngine; repo: string; hidden: string[]; mode: AgentMode; repos: string[]; access: AgentAccess; hosts: string[]; mcps: string[]; domains: string[] }; lessons: Lesson[]; claim?: { url: string; claim: string; name: string } | null };
export type Notice = { title: string; body: string; key: string; roomId: number; room: string };
type Options = { dataDir: string; notify?: (notice: Notice) => void; log?: (text: string) => void; engine?: string; claimMs?: number };

type Plan = { repo: string; plan: string; situation: string; approved: boolean };
/** Cách sửa đã đề xuất, lời đồng ý và các bản sửa. Giữ trên máy này, không gửi server. */
type Code = { plans: Record<string, Plan>; works: Work[] };
const EMPTY: Config = { url: "", token: "", stationKey: "", servers: {}, agent: { on: false, engine: "claude", repo: "", hidden: [], mode: "read", repos: [], access: "folder", hosts: [], mcps: [], domains: [] }, lessons: [] };
/** Phải khớp `API` ở deskby/server.mjs. */
const API = 2;
const MAX_LESSONS = 200;
const MOVE_RETRY = 5 * 60_000;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((done) => {
  const timer = setTimeout(done, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); done(); }, { once: true });
});

/** Dán cả câu mời hay link có ngoặc thì vẫn lấy đúng phần link. */
const linkIn = (text: string) => /https?:\/\/[^\s"'<>]+/i.exec(text)?.[0].replace(/[.,;:!?)\]]+$/, "") ?? text.trim().replace(/^["']|["']$/g, "");

/** Tách địa chỉ máy chủ và mã từ thứ người dùng nhập. Gõ thiếu https:// cũng được; máy trong nhà thì thử http. */
export function parseLink(text: string): { url: string; invite?: string; code?: string; device?: string } {
  const at = linkIn(text);
  const hash = at.indexOf("#");
  const address = (hash >= 0 ? at.slice(0, hash) : at).trim();
  let url: string;
  try {
    const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(address);
    const parsed = new URL(/^https?:\/\//i.test(address) ? address : `${local ? "http" : "https"}://${address}`);
    if (!/^https?:$/.test(parsed.protocol) || !/[.:]|^localhost$/.test(parsed.hostname)) throw new Error();
    url = parsed.origin;
  } catch { throw new Error("Đây chưa phải địa chỉ máy chủ. Ví dụ: phong.cong-ty.vn"); }
  const key = hash >= 0 ? at.slice(hash + 1) : "";
  if (/^moi-moi_[\w-]+$/.test(key)) return { url, invite: key.slice(4) };
  if (/^vao-nguoi_[\w-]+$/.test(key)) return { url, code: key.slice(4) };
  if (/^may-[A-Z0-9-]+$/i.test(key)) return { url, device: key.slice(4) };
  return { url };
}

const LABEL = hostname().slice(0, 60);

/** Ai mở được địa chỉ này: chỉ máy này, mạng nội bộ, hay mọi nơi. */
export function reachOf(url: string): View["reach"] {
  const host = /^https?:\/\/([^/:]+)/.exec(url)?.[1] ?? "localhost";
  if (/^(127\.|localhost$)/.test(host)) return "machine";
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ? "lan" : "all";
}

/** Nối một máy với server Deskby: đăng nhập, nghe tin mới, và chạy agent của chủ khi có việc. */
export class DeskbyLink {
  private readonly options: Options;
  private config: Config;
  private readonly file: string;
  private readonly codeFile: string;
  private readonly code: Code;
  private readonly deviceKey: DeviceKey;
  readonly runs: RunLog;
  private readonly watchers = new Set<(roomId: number | null) => void>();
  private life = new AbortController();
  private station: AbortController | null = null;
  private status: View["status"] = "unset";
  private movedAt = 0;
  private boundKey = "";
  private claimTimer: ReturnType<typeof setTimeout> | null = null;
  private stationStatus: LocalAgent["status"] = "off";
  private seen: { talk: Map<number, number>; inbox: Set<number>; asks: Set<number>; links: Set<number> } | null = null;

  constructor(options: Options) {
    this.options = options;
    mkdirSync(options.dataDir, { recursive: true });
    this.deviceKey = loadDeviceKey(options.dataDir);
    this.file = join(options.dataDir, "deskby.json");
    try {
      const saved = JSON.parse(readFileSync(this.file, "utf8"));
      this.config = { ...EMPTY, ...saved, servers: { ...(saved.servers ?? {}) }, agent: { ...EMPTY.agent, ...saved.agent } };
    } catch { this.config = structuredClone(EMPTY); }
    this.codeFile = join(options.dataDir, "sua-code.json");
    this.code = readJson<Code>(this.codeFile, { plans: {}, works: [] });
    this.runs = new RunLog(join(options.dataDir, "nhat-ky-agent.json"), () => this.emit(null));
  }

  mcps(): string[] {
    return listMcpServers(this.config.agent.repo);
  }

  start(): void {
    this.watchClaim();
    if (!this.config.token) return;
    this.status = "connecting";
    void this.listen(this.life.signal);
    void this.startStation();
  }

  stop(): void {
    if (this.claimTimer) clearTimeout(this.claimTimer);
    this.life.abort();
    this.station?.abort();
    this.watchers.clear();
  }

  watch(fn: (roomId: number | null) => void): () => void {
    this.watchers.add(fn);
    return () => { this.watchers.delete(fn); };
  }

  async view(): Promise<View> {
    let state: DeskbyState | null = null;
    if (this.config.token && this.status !== "denied") try { state = await this.request<DeskbyState>("/api/state"); } catch { /* trạng thái nối nói lên lí do */ }
    return {
      status: this.status, url: this.config.url, state, muted: state?.rooms.filter((r) => r.muted).map((r) => r.id) ?? [], reach: reachOf(state?.url ?? this.config.url), claiming: this.config.claim ? { name: this.config.claim.name } : null,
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

  /** Phòng thấy được mà chưa ở trong. */
  directory(): Promise<{ rooms: DirectoryRoom[] }> { return this.request<{ rooms: DirectoryRoom[] }>("/api/directory"); }

  devices(): Promise<{ devices: Device[] }> { return this.request<{ devices: Device[] }>("/api/devices"); }

  /** Phiên đang có chỉ được gửi về đúng máy chủ đã cấp nó. */
  private tokenFor(url: string): string { return url === this.config.url && this.status !== "denied" ? this.config.token : ""; }

  /** Nhập gì cũng được: địa chỉ, link mời, link thêm thiết bị, link riêng. Hỏi thử để biết chắc là máy chủ Deskby. */
  async check(text: string): Promise<Found> {
    const { url, invite, code, device } = parseLink(text);
    const hello = await call<{ deskby?: boolean; api?: number; password?: boolean }>(url, "", "/api/hello").catch((error: Error) => {
      if (error instanceof CallError) throw new Error(error.status === 421 ? error.message : "Địa chỉ này có người trả lời nhưng không phải máy chủ phòng của Deskby, hoặc máy chủ đã quá cũ.");
      throw error;
    });
    if (!hello.deskby || !hello.api) throw new Error("Địa chỉ này có người trả lời nhưng không phải máy chủ phòng của Deskby, hoặc máy chủ đã quá cũ.");
    if (hello.api !== API) throw new Error(hello.api > API ? "Máy chủ này mới hơn app. Hãy cập nhật Deskby trên máy này." : "Máy chủ này cũ hơn app. Nhờ người giữ máy chủ cập nhật.");
    if (invite) {
      if (!this.tokenFor(url)) await this.tryResume(url).catch(() => null);
      const look = await call<{ room: string; by: string; inside: boolean }>(url, this.tokenFor(url), "/api/invite", { token: invite });
      return { kind: "invite", url, link: text.trim(), ...look };
    }
    if (device) return { kind: "device", url, code: device, look: await this.lookDevice(url, device) };
    if (code) return { kind: "personal", url, link: text.trim() };
    // Trước khi hỏi đặt tên mới, kiểm tra xem máy này đã có tài khoản trên máy chủ này chưa.
    if (!this.tokenFor(url)) {
      const resumed = await this.tryResume(url).catch(() => null);
      if (resumed) return { kind: "reconnected", url, ...resumed };
    }
    return { kind: "server", url, password: !!hello.password };
  }

  /** Gắn khoá Ed25519 của máy này lên máy chủ để lần sau bị rớt phiên hay đổi máy chủ vẫn tự nhận ra. */
  private async bindDevice(memberId: string): Promise<void> {
    const { url, token } = this.config;
    if (!url || !token || !memberId) return;
    const tag = `${url}|${token}`;
    if (this.boundKey === tag) return;
    this.boundKey = tag;
    const pubKey = this.deviceKey.publicKey;
    const signature = this.deviceKey.sign(`deskby-bind:${memberId}:${pubKey}`);
    await call(url, token, "/api/devices/bind", { pubKey, signature, device: LABEL }).catch((error: Error) => {
      // Máy chủ cũ chưa có đường này (404) thì thôi, không coi là lỗi.
      if (!(error instanceof CallError && error.status === 404)) this.boundKey = "";
    });
  }

  /** Thử tự vào lại máy chủ bằng phiên đã lưu hoặc bằng cặp khoá thiết bị Ed25519. */
  private async tryResume(url: string, { skipSaved = false } = {}): Promise<{ name: string; rooms: number } | null> {
    const saved = this.config.servers?.[url];
    if (!skipSaved && saved?.token) {
      const state = await call<DeskbyState>(url, saved.token, "/api/state").catch(() => null);
      if (state?.me?.id) {
        await this.enter(url, saved.token, saved.stationKey ?? "");
        return { name: state.me.name, rooms: state.rooms.length };
      }
    }
    const pubKey = this.deviceKey.publicKey;
    const ask = await call<{ known?: boolean; challenge?: string }>(url, "", "/api/devices/challenge", { pubKey }).catch(() => null);
    if (!ask?.known || !ask.challenge) return null;
    const signature = this.deviceKey.sign(`deskby-resume:${ask.challenge}`);
    const resumed = await call<{ token?: string; name?: string; rooms?: number }>(url, "", "/api/devices/resume", { pubKey, challenge: ask.challenge, signature, app: true, device: LABEL }).catch(() => null);
    if (!resumed?.token) return null;
    await this.enter(url, resumed.token, saved?.stationKey ?? "");
    return { name: resumed.name ?? "", rooms: resumed.rooms ?? 0 };
  }

  /** Người dùng bấm Thử nối lại khi đang mất mạng hoặc máy chủ vừa bật lại. */
  reconnect(): void {
    if (!this.config.token) return;
    this.restart();
    this.emit(null);
  }

  lookDevice(url: string, code: string): Promise<DeviceLook> { return call<DeviceLook>(url, this.tokenFor(url), "/api/devices/claim", { code }); }

  async register(url: string, name: string, serverPassword: string): Promise<void> {
    const { token } = await call<{ token: string }>(url, "", "/api/register", { name, serverPassword: serverPassword.trim(), app: true, device: LABEL });
    await this.enter(url, token);
  }

  /** Máy này nhập mã của máy khác. Máy kia đồng ý thì tự vào, kể cả khi người dùng đã đóng màn hình này. */
  async claim(url: string, code: string, keep: "mine" | "theirs", name: string): Promise<void> {
    const { claim } = await call<{ claim: string }>(url, this.tokenFor(url), "/api/devices/claim", { code, keep, confirm: true, app: true, device: LABEL });
    this.save({ ...this.config, claim: { url, claim, name } });
    this.watchClaim();
    this.emit(null);
  }

  cancelClaim(): void {
    this.save({ ...this.config, claim: null });
    this.watchClaim();
    this.emit(null);
  }

  private watchClaim(): void {
    if (this.claimTimer) clearTimeout(this.claimTimer);
    this.claimTimer = null;
    const { claim } = this.config;
    if (!claim) return;
    this.claimTimer = setTimeout(() => {
      call<{ status: string; token?: string; merged?: boolean }>(claim.url, "", "/api/devices/claim/status", { claim: claim.claim }).then(async (r) => {
        if (this.config.claim?.claim !== claim.claim) return;
        if (r.status === "wait") { this.watchClaim(); return; }
        this.save({ ...this.config, claim: null });
        if (r.status === "yes") {
          if (r.token) await this.enter(claim.url, r.token);
          else this.restart(); // Gộp thì khoá cũ của máy này dùng tiếp, chỉ là đã thuộc tài khoản chung.
          this.options.notify?.({ title: tr`Máy này đã dùng chung tài khoản phòng "${claim.name}"`, body: tr`Mở mục Phòng để xem.`, key: `may-xong-${Date.now()}`, roomId: 0, room: "moi" });
        } else this.options.notify?.({ title: tr`Máy kia đã từ chối`, body: tr`Muốn thử lại thì tạo mã mới ở máy đó.`, key: `may-khong-${Date.now()}`, roomId: 0, room: "moi" });
        this.emit(null);
      }, (error: Error) => {
        if (error instanceof CallError && error.status === 410 && this.config.claim?.claim === claim.claim) this.cancelClaim();
        else this.watchClaim();
      });
    }, this.options.claimMs ?? 2500);
    (this.claimTimer as { unref?: () => void }).unref?.();
  }

  /** Nhận khoá của một máy chủ và chuyển hẳn sang đó. Agent đang bật thì nối lại bằng khoá trực mới. */
  private async enter(url: string, token: string, stationKey = ""): Promise<void> {
    const servers = { ...(this.config.servers ?? {}), [url]: { token, ...(stationKey && { stationKey }) } };
    this.boundKey = "";
    this.save({ ...this.config, url, token, stationKey, servers });
    this.restart();
    if (this.config.agent.on) await this.saveAgent(this.config.agent);
    this.emit(null);
  }

  /** Thôi dùng máy chủ này ở máy này. Khoá thiết bị vẫn còn ở máy chủ để lần sau quay lại tự nhận ra, trừ khi chủ chủ động gỡ trong mục Thiết bị. */
  async leaveServer(): Promise<void> {
    const { url, token, stationKey } = this.config;
    const loggedOut = url && token ? await this.request("/api/logout", {}).then(() => true, () => false) : false;
    const servers = { ...(this.config.servers ?? {}) };
    if (url) {
      if (loggedOut) delete servers[url];
      else if (token) servers[url] = { token, ...(stationKey && { stationKey }) };
    }
    this.station?.abort();
    this.station = null;
    this.stationStatus = "off";
    this.boundKey = "";
    this.save({ ...this.config, url: "", token: "", stationKey: "", servers, agent: { ...this.config.agent, on: false }, claim: null });
    this.status = "unset";
    this.restart();
    this.emit(null);
  }

  async connect(link: string, name: string, keepName = false): Promise<number | null> {
    const { url, invite, code } = parseLink(link);
    const device = { app: true, device: LABEL };
    if (!invite && !code) throw new Error("Link này không phải link mời hay link riêng của Deskby");
    const result = invite
      ? await call<{ token?: string; roomId: number }>(url, this.tokenFor(url), "/api/invite", { token: invite, join: true, name, keepName, ...device })
      : await call<{ token: string; roomId?: number }>(url, "", "/api/login", { code, ...device });
    if (result.token) await this.enter(url, result.token);
    this.emit(null);
    return result.roomId ?? null;
  }

  async saveAgent(input: Pick<Config["agent"], "on" | "repo" | "hidden"> & Partial<Config["agent"]>): Promise<void> {
    const agent = { ...EMPTY.agent, ...input };
    agent.repo = cleanPath(agent.repo);
    agent.repos = agent.repos.map(cleanPath);
    agent.hidden = agent.repo ? agent.hidden.map((item) => insidePath(agent.repo, item)) : [];
    agent.mcps = [...new Set((agent.mcps ?? []).map((x) => x.trim()).filter(Boolean))];
    agent.domains = [...new Set((agent.domains ?? []).map((x) => x.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "")).filter(Boolean))];
    if (agent.on) {
      // Chưa chọn folder vẫn bật được: agent dựa vào câu đã dạy và tin trong phòng, còn lại hỏi chủ.
      if (agent.repo) {
        if (!statSync(agent.repo, { throwIfNoEntry: false })?.isDirectory()) throw new Error("Không thấy folder tri thức này trên máy");
        shareKnowledge(agent.repo, ["."], this.workdir, agent.hidden); // Sai mục cần giấu thì báo ngay lúc lưu.
      }
      if (agent.mode !== "read") {
        if (!agent.repos.length) throw new Error("Chọn ít nhất một repo agent được sửa");
        await this.builder.check(agent.repos);
      }
    }
    let { stationKey } = this.config;
    // Tắt rồi bật lại ở máy này là giành quyền trực về đây, nên xin khoá mới khi khoá cũ đã bị thay.
    if (agent.on && !stationKey) stationKey = (await this.request<{ key: string }>("/api/agent/key", {})).key;
    const servers = this.config.url && this.config.token ? { ...(this.config.servers ?? {}), [this.config.url]: { token: this.config.token, ...(stationKey && { stationKey }) } } : this.config.servers;
    this.save({ ...this.config, stationKey, servers, agent });
    void this.startStation();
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
    if (remember) item = (await this.request<DeskbyState>("/api/state")).inbox.find((i) => i.id === jobId);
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
        if (res.status === 401) {
          // Thử tự khôi phục bằng khoá thiết bị trước khi kết luận bị gỡ (nếu đã bị gỡ khỏi Thiết bị thì máy chủ từ chối).
          const resumed = await this.tryResume(this.config.url, { skipSaved: true }).catch(() => null);
          if (resumed) return;
          return this.setStatus("denied");
        }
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
  private async follow(state: DeskbyState): Promise<boolean> {
    const { url, token } = this.config;
    if (!state.url || state.url === url || Date.now() - this.movedAt < MOVE_RETRY) return false;
    if (url.startsWith("https:") && !state.url.startsWith("https:")) return false; // không đưa phiên sang đường không mã hoá
    this.movedAt = Date.now();
    const there = await call<DeskbyState>(state.url, token, "/api/state").catch(() => null);
    if (there?.me.id !== state.me.id || this.config.url !== url) return false;
    this.options.log?.(`Deskby chuyển sang ${state.url}`);
    const servers = { ...(this.config.servers ?? {}), [state.url]: { token, ...(this.config.stationKey && { stationKey: this.config.stationKey }) } };
    this.boundKey = "";
    this.save({ ...this.config, url: state.url, servers });
    this.restart();
    return true;
  }

  /** So với lần trước để biết tin nào mới mà báo. Lần đầu chỉ ghi nhớ, không báo dồn. */
  private async announce(): Promise<void> {
    const state = await this.request<DeskbyState>("/api/state");
    void this.bindDevice(state.me.id);
    if (await this.follow(state)) return;
    if (!this.options.notify) return;
    const first = !this.seen;
    const seen = (this.seen ??= { talk: new Map(), inbox: new Set(), asks: new Set(), links: new Set() });
    for (const room of state.rooms) {
      const { last } = room;
      if (!last || last.id <= (seen.talk.get(room.id) ?? 0)) continue;
      seen.talk.set(room.id, last.id);
      if (first || last.memberId === state.me.id || room.muted) continue;
      this.options.notify({ title: room.name, body: `${last.role === "agent" ? tr`Agent của ${last.name}` : last.name}: ${last.role === "system" ? trText(last.text) : last.text}`, key: `tin-${last.id}`, roomId: room.id, room: room.name });
    }
    for (const a of state.asks ?? []) {
      if (seen.asks.has(a.id)) continue;
      seen.asks.add(a.id);
      if (!first) this.options.notify({ title: tr`${a.name} xin vào phòng`, body: `"${a.room}"${a.note ? `: ${a.note}` : ""}`, key: `xin-${a.id}`, roomId: 0, room: "moi" });
    }
    for (const l of state.links ?? []) {
      if (seen.links.has(l.id)) continue;
      seen.links.add(l.id);
      this.options.notify({ title: tr`"${l.label}" xin dùng tài khoản phòng của bạn`, body: tr`Mở mục Phòng để đồng ý hoặc từ chối.`, key: `may-${l.id}`, roomId: 0, room: "moi" });
    }
    for (const item of state.inbox) {
      if (seen.inbox.has(item.id)) continue;
      seen.inbox.add(item.id);
      if (!first) this.options.notify({ title: tr`${item.requester} cần bạn quyết`, body: item.situation || item.text, key: `viec-${item.id}`, roomId: item.room_id, room: item.room });
    }
  }

  private async startStation(): Promise<void> {
    this.station?.abort();
    this.station = null;
    this.stationStatus = "off";
    const { agent, stationKey, url } = this.config;
    if (!agent.on || !stationKey) return;
    const stop = new AbortController();
    this.station = stop;
    this.stationStatus = "offline";
    const engine = this.options.engine ?? agent.engine ?? "claude";
    // Dùng máy thì xem được ở mọi ổ; lệnh và MCP chỉ-đọc nào được chạy do guard.mjs quyết.
    const machine = agent.access === "machine" && getEngine(engine).machine
      ? { hosts: agent.hosts, mcps: agent.mcps ?? [], domains: agent.domains ?? [], repo: agent.repo, hidden: agent.hidden.map((item) => join(agent.repo, item)), roots: await drives() }
      : null;
    if (stop.signal.aborted) return;
    // Agent chỉ thấy bản chép đã bỏ phần giấu và khoá. Sửa mã thì theo chế độ chủ chọn, luôn trên nhánh riêng.
    const config = { deskby: url, key: stationKey, engine, machine, repo: agent.repo, share: agent.repo ? ["."] : [], hidden: agent.hidden, folders: [], whole: true, hasKnowledge: !!agent.repo, timeoutSec: machine ? 390 : 300, mode: agent.mode, repos: agent.repos,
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
      runs: { start: (job: Parameters<RunLog["start"]>[0] & { readOnly?: boolean }) => this.runs.start(job, { engine: getEngine(engine).label, machine: !!machine && !job.readOnly }) },
      lessons: () => this.config.lessons.map((l) => `## ${l.question}\n\n${l.answer}\n`).join("\n"),
    };
    void runStation(config, {
      signal: stop.signal, workdir: this.workdir, log: this.options.log,
      onStatus: (status: LocalAgent["status"]) => {
        if (this.station !== stop) return;
        this.stationStatus = status;
        if (status === "stopped") this.save({ ...this.config, stationKey: "", agent: { ...this.config.agent, on: false } });
        this.emit(null);
      },
    }).catch((error: Error) => this.options.log?.(`Agent dừng: ${error.message}`));
  }
}

export class CallError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) { super(message); this.status = status; this.code = code; }
}

async function call<T>(url: string, token: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url + path, {
      method: body === undefined ? "GET" : "POST", signal: (AbortSignal as unknown as { timeout(ms: number): AbortSignal }).timeout(15000),
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch { throw new Error("Không nối được máy chủ. Kiểm tra địa chỉ và mạng, hoặc máy chủ đang tắt."); }
  const data = await res.json().catch(() => ({})) as { error?: string; code?: string };
  if (!res.ok) throw new CallError(data.error ?? `Server Deskby trả lỗi ${res.status}`, res.status, data.code);
  return data as T;
}
