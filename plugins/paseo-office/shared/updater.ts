
import { tr } from "./text.ts";/** Phần cài bản mới do app Office cung cấp. Bản 5 trở về trước chỉ có begin, append, install. */
export type Installer = {
  append(base64: string): Promise<number>;
  install(): Promise<void>;
  begin?(): Promise<void>;
  prepare?(build: number): Promise<number>;
  discard?(): Promise<void>;
  /** Máy tính tự soát mã băm trước khi cho cài. */
  verify?(sha256: string): Promise<boolean>;
  metered?(): Promise<boolean>;
  progress?(percent: number): Promise<void>;
  finish?(ready: boolean): Promise<void>;
  pause?(ms: number): Promise<void>;
};
export type Latest = { build: number; size: number; notes: string; sha256?: string };
export type Part = (input: { build: number; offset: number }) => Promise<{ data: string; next: number }>;
export type UpdateState = { phase: "idle" | "loading" | "waiting" | "ready"; percent: number; error: string };

const RETRY_MS = [2000, 5000, 10_000, 20_000, 30_000];

/**
 * Tải bản mới, sống độc lập với màn hình: rời màn hình không mất, đứt mạng thì chờ rồi tải tiếp đúng chỗ dở,
 * tải xong thì giữ file để chỉ còn việc cài.
 */
export class Updater {
  state: UpdateState = { phase: "idle", percent: 0, error: "" };
  private readonly listeners = new Set<() => void>();
  private readonly app: Installer;
  private part: Part | null = null;
  private target: Latest | null = null;
  private running = false;
  private stopped = false;

  constructor(app: Installer) { this.app = app; }

  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = (): UpdateState => this.state;

  /** Báo có bản mới. File đã tải đủ từ lần trước thì nhận ra ngay; có wifi thì tự tải trước. */
  async offer(latest: Latest, part: Part): Promise<void> {
    this.part = part;
    if (this.target?.build === latest.build || this.running) return;
    this.target = latest;
    this.set({ phase: "idle", percent: 0, error: "" });
    if (!this.app.prepare) return; // app cũ không giữ được file, đợi người dùng bấm
    const have = await this.app.prepare(latest.build);
    if (have === latest.size && (await this.sound(latest))) { this.set({ phase: "ready", percent: 100, error: "" }); return; }
    if (have > 0 && have < latest.size) this.set({ phase: "idle", percent: percentOf(have, latest.size), error: "" });
    if (!(await this.app.metered?.())) await this.download();
  }

  async download(): Promise<void> {
    const { target, part, app } = this;
    if (!target || !part || this.running) return;
    this.running = true;
    this.stopped = false;
    let have = 0, failures = 0;
    try {
      if (app.prepare) have = await app.prepare(target.build);
      else await app.begin?.();
      if (have > target.size) { await app.discard?.(); have = 0; }
      while (have < target.size && !this.stopped) {
        const percent = percentOf(have, target.size);
        this.set({ phase: failures ? "waiting" : "loading", percent, error: "" });
        await app.progress?.(percent).catch(() => {}); // không hiện được thông báo thì vẫn tải
        let piece;
        try {
          piece = await this.part!({ build: target.build, offset: have });
          failures = 0;
        } catch (error) {
          if (/bản mới hơn/.test((error as Error).message)) throw error;
          this.set({ phase: "waiting", percent, error: "" });
          await this.wait(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
          continue;
        }
        if (piece.next === have) throw new Error(tr`File cài bị thiếu, thử lại nhé`);
        const saved = await app.append(piece.data);
        if (saved !== piece.next) { await app.discard?.(); throw new Error(tr`File cài bị lệch, thử lại nhé`); }
        have = saved;
      }
      const ready = have === target.size;
      if (ready && !(await this.sound(target))) { have = 0; throw new Error(tr`File cài bị lệch, thử lại nhé`); }
      await app.finish?.(ready).catch(() => {});
      this.set({ phase: ready ? "ready" : "idle", percent: percentOf(have, target.size), error: "" });
    } catch (error) {
      await app.finish?.(false).catch(() => {});
      this.set({ phase: "idle", percent: percentOf(have, target.size), error: (error as Error).message });
    } finally { this.running = false; }
  }

  /** Dừng, giữ phần đã tải. */
  stop(): void { this.stopped = true; }

  async install(): Promise<void> {
    try { await this.app.install(); } catch (error) { this.set({ ...this.state, error: (error as Error).message }); }
  }

  /** File đã đủ byte có đúng là bản được phát không; sai thì bỏ để tải lại từ đầu. */
  private async sound({ sha256 }: Latest): Promise<boolean> {
    if (!this.app.verify || (await this.app.verify(sha256 ?? ""))) return true;
    await this.app.discard?.();
    return false;
  }
  private wait(ms: number): Promise<void> {
    return this.app.pause ? this.app.pause(ms) : new Promise((done) => { setTimeout(done, ms); });
  }
  private set(state: UpdateState): void {
    this.state = state;
    for (const fn of this.listeners) fn();
  }
}

const percentOf = (have: number, size: number) => Math.min(100, Math.floor((have / size) * 100));
