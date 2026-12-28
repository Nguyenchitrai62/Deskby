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

/** App có cảnh nền thì màn của Deskby để trong suốt cho thấy cảnh. */
export const pageColor = (surface: string) => ((deskbyApp as { hasScene?(): boolean } | undefined)?.hasScene?.() ? "transparent" : surface);
