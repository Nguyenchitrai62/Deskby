import { join } from "node:path";
import type { ResumeWait } from "../shared/work";
import { readJson, writeJson } from "./json-file.ts";
import { isLimitError, parseReset } from "./limits.ts";
import { tr } from "../shared/text.ts";

type Outcome = { kind: "completed" } | { kind: "failed"; error: { message: string; code?: string } } | { kind: "canceled"; reason: string };
type Agent = { id: string; title: string | null; parentAgentId: string | null };
export type AgentPort = {
  /** null: chat đã xoá hoặc đã cất. */
  status(agentId: string): Promise<"idle" | "running" | "error" | "closed" | "initializing" | null>;
  send(agentId: string, text: string): Promise<void>;
};
type Options = { dataDir: string; agents: AgentPort; notify(n: { title: string; body: string; key: string; agentId: string }): void; changed(): void; now?: () => number; log?(text: string): void };
type Store = { enabled: boolean; waiting: Record<string, ResumeWait> };

export const RESUME_TEXT = "Hạn mức đã mở lại. Làm tiếp việc đang dở từ đúng chỗ vừa dừng, không làm lại phần đã xong.";
const AFTER_RESET = 60_000; // mở lại đúng phút thì hay còn báo hết
const GUESS = 30 * 60_000; // không đọc được giờ mở lại thì thử mỗi 30 phút
const MAX_TRIES = 48;
const MAX_TIMER = 2 ** 31 - 1;

/** Chat dừng vì hết hạn mức thì hẹn giờ, tới lúc mở lại tự bảo agent làm tiếp. */
export class AutoResume {
  private readonly o: Options;
  private readonly file: string;
  private store: Store;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly ours = new Set<string>();
  private readonly listeners = new Map<string, ((resumed: boolean) => void)[]>();

  constructor(options: Options) {
    this.o = options;
    this.file = join(options.dataDir, "chay-tiep.json");
    this.store = readJson<Store>(this.file, { enabled: true, waiting: {} });
  }

  start(): void {
    let gap = 5000; // máy vừa bật lại: các chat quá giờ chạy lần lượt, đừng dồn một lúc
    for (const [id, w] of Object.entries(this.store.waiting)) {
      const late = w.at <= this.now();
      this.arm(id, late ? gap : w.at - this.now());
      if (late) gap += 5000;
    }
  }

  stop(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  view(): Store { return this.store; }

  setEnabled(enabled: boolean): void {
    this.store.enabled = enabled;
    if (!enabled) for (const id of Object.keys(this.store.waiting)) this.drop(id, false);
    this.save();
  }

  onTurnStart(agentId: string): void {
    // Người dùng tự nhắn tiếp thì thôi hẹn; lượt do mình bảo chạy thì giữ để đếm số lần.
    if (this.ours.delete(agentId) || !this.store.waiting[agentId]) return;
    this.drop(agentId, false);
    this.save();
  }

  onTurnEnd(agent: Agent, outcome: Outcome): void {
    const before = this.store.waiting[agent.id];
    const limited = outcome.kind === "failed" && isLimitError(outcome.error.code, outcome.error.message);
    if (!limited) {
      if (before) { this.drop(agent.id, outcome.kind === "completed"); this.save(); }
      return;
    }
    // Agent con thì chat mẹ sẽ lo.
    if (!this.store.enabled || agent.parentAgentId) return;
    const tries = (before?.tries ?? 0) + (before ? 1 : 0);
    if (tries >= MAX_TRIES) { this.drop(agent.id, false); this.save(); return; }
    const reset = parseReset(outcome.error.message, this.now());
    const at = reset ? reset + AFTER_RESET : this.now() + GUESS;
    this.store.waiting[agent.id] = { title: agent.title ?? "Chat chưa đặt tên", at, exact: !!reset, tries, since: before?.since ?? this.now() };
    this.arm(agent.id, at - this.now());
    this.save();
    if (!before) this.o.notify({ title: tr`Hết hạn mức`, body: reset ? tr`"${agent.title ?? "Chat"}" sẽ tự chạy tiếp lúc ${clock(at)}` : tr`"${agent.title ?? "Chat"}" sẽ tự chạy tiếp khi hạn mức mở lại`, key: `het-${agent.id}-${at}`, agentId: agent.id });
  }

  cancel(agentId: string): void {
    this.drop(agentId, false);
    this.save();
  }

  async runNow(agentId: string): Promise<void> {
    if (this.store.waiting[agentId]) await this.fire(agentId);
  }

  isWaiting(agentId: string): boolean { return !!this.store.waiting[agentId]; }

  /** Xong khi chat này chạy lại được tới cuối, hoặc người dùng huỷ hẹn. */
  settled(agentId: string): Promise<boolean> {
    if (!this.store.waiting[agentId]) return Promise.resolve(false);
    return new Promise((done) => { this.listeners.set(agentId, [...(this.listeners.get(agentId) ?? []), done]); });
  }

  private now(): number { return (this.o.now ?? Date.now)(); }

  private save(): void {
    writeJson(this.file, this.store);
    this.o.changed();
  }

  private drop(agentId: string, resumed: boolean): void {
    clearTimeout(this.timers.get(agentId));
    this.timers.delete(agentId);
    delete this.store.waiting[agentId];
    for (const done of this.listeners.get(agentId) ?? []) done(resumed);
    this.listeners.delete(agentId);
  }

  private arm(agentId: string, ms: number): void {
    clearTimeout(this.timers.get(agentId));
    const timer = setTimeout(() => {
      this.timers.delete(agentId);
      const w = this.store.waiting[agentId];
      if (!w) return;
      if (w.at > this.now()) this.arm(agentId, w.at - this.now());
      else void this.fire(agentId);
    }, Math.min(Math.max(ms, 0), MAX_TIMER));
    timer.unref?.();
    this.timers.set(agentId, timer);
  }

  private async fire(agentId: string): Promise<void> {
    const wait = this.store.waiting[agentId];
    if (!wait) return;
    try {
      const status = await this.o.agents.status(agentId);
      if (!this.store.waiting[agentId]) return;
      if (status === null || status === "running" || status === "initializing") { this.drop(agentId, false); this.save(); return; }
      this.ours.add(agentId);
      await this.o.agents.send(agentId, RESUME_TEXT);
      this.o.log?.(`Chạy tiếp: ${wait.title}`);
      this.o.notify({ title: tr`Đã chạy tiếp`, body: tr`Hạn mức mở lại, "${wait.title}" đang làm tiếp`, key: `tiep-${agentId}-${wait.at}`, agentId });
    } catch (error) {
      this.ours.delete(agentId);
      this.o.log?.(`Chưa chạy tiếp được "${wait.title}": ${(error as Error).message}`);
      if (!this.store.waiting[agentId]) return;
      wait.at = this.now() + 5 * 60_000;
      wait.tries += 1;
      if (wait.tries >= MAX_TRIES) this.drop(agentId, false);
      else this.arm(agentId, wait.at - this.now());
      this.save();
    }
  }
}

const clock = (ms: number) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}${d.toDateString() === new Date().toDateString() ? "" : tr` ngày ${d.getDate()}/${d.getMonth() + 1}`}`; };
