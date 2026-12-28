import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { getLook, lookChanges, saveLook, type Look } from "../shared/work";
import { deskbyApp } from "./app-update";

type Door = { get(): Look | null; apply(look: Look): void; subscribe(listener: () => void): () => void };
const door = () => (deskbyApp as { look?: Door } | undefined)?.look;

/** Đổi giao diện ở một máy thì các máy khác nối vào cùng máy tính này đổi theo. Đổi sau cùng thắng. */
export function useSyncLook(): void {
  const fetchLook = useRpc(getLook);
  const save = useRpc(saveLook);
  const seen = useRef(0);
  const settle = (remote: Look | null) => {
    const app = door(), local = app?.get();
    if (!app || !local) return;
    if (remote && remote.at > local.at) { seen.current = remote.at; app.apply(remote); }
    else if (local.at > Math.max(remote?.at ?? 0, seen.current)) { seen.current = local.at; save(local).catch(() => { seen.current = 0; }); }
  };
  const live = useSubscription(lookChanges, {}, settle);
  useEffect(() => {
    if (live.status !== "live") return;
    let stop: (() => void) | undefined;
    fetchLook({}).then(({ look }) => { settle(look); stop = door()?.subscribe(() => settle(null)); }, () => {});
    return () => stop?.();
  }, [live.status]);
}

export const hasScene = () => Boolean((deskbyApp as { hasScene?(): boolean } | undefined)?.hasScene?.());

/** App có cảnh nền thì màn của Deskby để trong suốt cho thấy cảnh. */
export const pageColor = (surface: string) => (hasScene() ? "transparent" : surface);

/** Tấm nền tương phản cao cho vùng nội dung khi app có cảnh nền; nền phẳng giữ nguyên. */
export function contentSurface(hex: string): string {
  if (!hasScene() || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  // Nền sáng cần đục hơn một chút để chữ phụ vẫn đọc rõ trên ảnh tối.
  const light = (0.3 * r + 0.59 * g + 0.11 * b) / 255 > 0.5;
  return `rgba(${r}, ${g}, ${b}, ${light ? 0.92 : 0.9})`;
}
