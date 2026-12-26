import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { nextRun, titleOf } from "../shared/rule.ts";
import type { Job, Run, jobInput } from "../shared/work";
import { readJson, writeJson } from "./json-file.ts";
import { tr, trText } from "../shared/text.ts";

export type Result = { status: "idle" | "error" | "permission" | "timeout"; text: string; error: string | null };
export type Runner = {
  /** Mở chat mới, trả về mã ngay khi tạo xong. */
  create(job: Job, prompt: string): Promise<string>;
  /** false: chat cũ đã xoá hoặc đã cất. */
  exists(agentId: string): Promise<boolean>;
  send(agentId: string, prompt: string): Promise<void>;
  wait(agentId: string): Promise<Result>;
};
type Options = {
  dataDir: string; runner: Runner; now?: () => number; log?(text: string): void; changed(): void;
  notify(n: { title: string; body: string; key: string; jobId: string }): void;
  limits: { isWaiting(agentId: string): boolean; settled(agentId: string): Promise<boolean> };
};

export const NOTHING = "KHONG_CO_GI";
/** Câu của người dùng thường có cả giờ giấc, agent dễ tưởng phải đi đặt lịch. */
const NOW_NOTE = "(Đã tới giờ theo lịch. Làm ngay một lần, đừng tạo lịch hay hẹn giờ thêm.)";
const KEEP_RUNS = 20;
const MAX_TEXT = 20000;
const CATCH_UP = 12 * 36e5; // máy tắt lỡ giờ chưa quá 12 tiếng thì chạy bù một lần
const MAX_TIMER = 2 ** 31 - 1;

/** Việc chạy theo lịch. Kết quả gom về một chỗ để đọc ngay, không phải đi tìm trong từng chat. */
export class Schedule {
  private readonly o: Options;
  private readonly file: string;
  private jobs: Job[];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(options: Options) {
    this.o = options;
    this.file = join(options.dataDir, "lich.json");
    this.jobs = readJson<{ jobs: Job[] }>(this.file, { jobs: [] }).jobs;
  }

  start(): void {
    const now = this.now();
    for (const job of this.jobs) {
      for (const run of job.runs) if (run.status === "running" || run.status === "waiting") Object.assign(run, { status: "failed", text: "Máy tắt giữa chừng" });
      if (!job.enabled || job.nextAt === null || job.nextAt > now) continue;
      if (now - job.nextAt > CATCH_UP) job.nextAt = nextRun(job.rule, now, null);
      else job.nextAt = now + 10_000;
    }
    this.save();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  list(): Job[] { return this.jobs; }

  saveJob(input: z.output<typeof jobInput>): string {
    if (!statSync(input.cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Error("Không thấy folder này trên máy");
    const { id, ...rest } = input;
    const title = rest.title || titleOf(rest.prompt);
    const old = id ? this.jobs.find((j) => j.id === id) : undefined;
    if (id && !old) throw new Error("Lịch này không còn nữa");
    const enabled = old?.enabled ?? true;
    const moved = old && (old.cwd !== rest.cwd || old.provider !== rest.provider);
    const job: Job = { ...rest, title, id: old?.id ?? randomUUID(), enabled, chatId: moved ? null : (old?.chatId ?? null), runs: old?.runs ?? [], nextAt: enabled ? nextRun(rest.rule, this.now(), null) : null };
    if (old) this.jobs[this.jobs.indexOf(old)] = job;
    else this.jobs.push(job);
    this.save();
    return job.id;
  }

  enable(id: string, enabled: boolean): void {
    const job = this.find(id);
    job.enabled = enabled;
    job.nextAt = enabled ? nextRun(job.rule, this.now(), null) : null;
    this.save();
  }

  remove(id: string): void {
    this.jobs = this.jobs.filter((j) => j.id !== id);
    this.save();
  }

  /** Trả về ngay; `done` xong khi có kết quả. */
  run(id: string): { done: Promise<void> } {
    const job = this.find(id);
    if (job.runs.some((r) => r.status === "running" || r.status === "waiting")) throw new Error("Việc này đang chạy rồi");
    return { done: this.work(job) };
  }

  private now(): number { return (this.o.now ?? Date.now)(); }

  private find(id: string): Job {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) throw new Error("Lịch này không còn nữa");
    return job;
  }

  private save(): void {
    writeJson(this.file, { jobs: this.jobs });
    this.arm();
    this.o.changed();
  }

  private arm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const next = Math.min(...this.jobs.map((j) => (j.enabled ? (j.nextAt ?? Infinity) : Infinity)));
    if (this.stopped || !Number.isFinite(next)) return;
    this.timer = setTimeout(() => this.tick(), Math.min(Math.max(next - this.now(), 0), MAX_TIMER));
    this.timer.unref?.();
  }

  private tick(): void {
    const now = this.now();
    const due = this.jobs.filter((j) => j.enabled && j.nextAt !== null && j.nextAt <= now);
    for (const job of due) job.nextAt = nextRun(job.rule, now, now);
    this.save();
    for (const job of due) {
      // Lần trước chưa xong thì bỏ lượt này, đừng chồng lên nhau.
      if (job.runs.some((r) => r.status === "running" || r.status === "waiting")) continue;
      void this.work(job);
    }
  }

  private async work(job: Job): Promise<void> {
    const began = this.now();
    const run: Run = { at: began, status: "running", text: "", agentId: null, ms: null };
    job.runs = [run, ...job.runs].slice(0, KEEP_RUNS);
    this.save();
    // Sửa lịch trong lúc chạy tạo ra bản mới của việc, nhưng dùng chung danh sách lần chạy.
    const current = () => this.jobs.find((j) => j.id === job.id);
    try {
      const prompt = job.quiet ? `${job.prompt}\n\n${NOW_NOTE}\n\nNếu không có gì đáng báo cho tôi thì trả lời đúng một chữ: ${NOTHING}` : `${job.prompt}\n\n${NOW_NOTE}`;
      const old = job.sameChat ? job.chatId : null;
      if (old && (await this.o.runner.exists(old))) {
        run.agentId = old;
        await this.o.runner.send(old, prompt);
      } else {
        run.agentId = await this.o.runner.create(job, prompt);
        const kept = current();
        if (kept?.sameChat) kept.chatId = run.agentId;
      }
      this.save();
      let result = await this.o.runner.wait(run.agentId);
      while (result.status === "error" && this.o.limits.isWaiting(run.agentId)) {
        Object.assign(run, { status: "waiting", text: "Hết hạn mức, sẽ tự chạy tiếp" });
        this.save();
        if (!(await this.o.limits.settled(run.agentId))) break;
        result = await this.o.runner.wait(run.agentId);
      }
      const text = result.text.trim();
      if (result.status === "permission") Object.assign(run, { status: "asking", text: text || "Agent đang chờ bạn cho phép" });
      else if (result.status !== "idle") Object.assign(run, { status: "failed", text: result.error || (result.status === "timeout" ? "Chạy quá lâu" : "Agent bị lỗi") });
      else if (job.quiet && (!text || text.replace(/[^A-Z_]/g, "") === NOTHING)) Object.assign(run, { status: "quiet", text: "Không có gì mới" });
      else Object.assign(run, { status: "done", text: text || "Xong, agent không viết gì thêm" });
    } catch (error) {
      Object.assign(run, { status: "failed", text: (error as Error).message });
    }
    if (this.stopped) return;
    run.text = run.text.slice(0, MAX_TEXT);
    run.ms = this.now() - began;
    this.save();
    if (run.status !== "quiet" && current()) this.o.notify({ title: run.status === "failed" ? tr`${job.title}: bị lỗi` : run.status === "asking" ? tr`${job.title}: cần bạn` : job.title, body: trText(run.text).replace(/[*_`#>]/g, "").slice(0, 300), key: `lich-${job.id}-${began}`, jobId: job.id });
    this.o.log?.(`Lịch "${job.title}": ${run.status}, ${Math.round((run.ms ?? 0) / 1000)} giây`);
  }
}
