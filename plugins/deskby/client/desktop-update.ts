import { useSyncExternalStore } from "react";

/** Trạng thái do app máy tính gửi lên, xem deskby-desktop/ban-moi.cjs. */
export type DesktopState = { phase: "idle" | "loading" | "waiting" | "ready" | "installing" | "failed"; build: number; size: number; notes: string; percent: number; error: string };
export type DesktopDoor = { state(): Promise<DesktopState>; check(): Promise<void>; restart(): Promise<void>; onChange(listener: (state: DesktopState) => void): void };

const IDLE: DesktopState = { phase: "idle", build: 0, size: 0, notes: "", percent: 0, error: "" };

/** App máy tính tự tìm, tải và dựng bản mới; giao diện chỉ xem tới đâu và bấm khởi động lại. */
export class DesktopUpdate {
  private state = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly door: DesktopDoor | null;

  constructor(door: DesktopDoor | null) {
    this.door = door;
    if (!door) return;
    door.onChange((state) => this.set(state));
    void door.state().then((state) => this.set(state), () => {});
  }

  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = (): DesktopState => this.state;
  check(): void { void this.door?.check().catch(() => {}); }
  async restart(): Promise<void> {
    try { await this.door?.restart(); } catch (error) { this.set({ ...this.state, error: (error as Error).message }); }
  }
  private set(state: DesktopState): void {
    this.state = state;
    for (const fn of this.listeners) fn();
  }
}

export const useDesktopUpdate = (update: DesktopUpdate): DesktopState => useSyncExternalStore(update.subscribe, update.snapshot, update.snapshot);
