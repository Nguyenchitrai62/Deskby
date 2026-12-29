import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { View } from "react-native";
import { Updater, type Installer, type UpdateState } from "../shared/updater";
import { getUpdate, getUpdatePart } from "../shared/work";
import { DesktopUpdate, useDesktopUpdate, type DesktopDoor } from "./desktop-update";
import { Button, Card, T, type Theme } from "./ui";
import { isEnglish, tr } from "../shared/text.ts";

type DeskbyApp = { build: number; platform: string; update: Installer | null; desktop?: { build: number; update?: DesktopDoor } };
/** Có khi chạy trong app Deskby; app Paseo gốc thì không. */
export const deskbyApp = (globalThis as { __DESKBY_APP__?: DeskbyApp }).__DESKBY_APP__;
const updater = deskbyApp?.update ? new Updater(deskbyApp.update) : null;
/** App máy tính tự lo việc tải; chỗ này chỉ hiện trạng thái. */
const desktop = new DesktopUpdate(deskbyApp?.desktop?.update ?? null);
const kind = deskbyApp?.desktop ? "windows" : "android";
/** Trên máy tính, giao diện có thể mới hơn app đã cài, nên so với bản đã cài. */
const installed = deskbyApp?.desktop?.build ?? deskbyApp?.build ?? 0;
const CHECK_MS = 30 * 60_000;

/** Bản mới hơn bản đang chạy, nếu có. Gọi ở menu nên app vừa mở là kiểm, có wifi thì tải trước luôn. */
export function useAppUpdate(hostId: string) {
  const onDesktop = useDesktopUpdate(desktop);
  const latest = useRpc(getUpdate);
  const part = useRpc(getUpdatePart);
  const { data } = useQuery({ queryKey: ["app-update", hostId], queryFn: () => latest({ kind }), enabled: !!updater, staleTime: 60_000, refetchInterval: CHECK_MS, retry: false });
  const next = data?.latest && data.latest.build > installed ? data.latest : null;
  useEffect(() => { if (next && updater) void updater.offer(next, (input) => part({ ...input, kind })); }, [next?.build]);
  return onDesktop.build > installed ? onDesktop : next;
}

const IDLE: UpdateState = { phase: "idle", percent: 0, error: "" };
const noState = () => IDLE;
const noSubscribe = () => () => {};

/** Ghi chú viết hai thứ tiếng, tiếng Anh nằm sau dòng ---. */
const notesFor = (notes: string) => { const [vi, en] = notes.split(/\n---\n/); return (isEnglish() && en) || vi; };

/** Tải và dựng chạy ngầm, nên thẻ này chỉ có một việc để bấm: khởi động lại. */
function DesktopCard({ theme }: { theme: Theme }) {
  const { phase, build, size, notes, percent, error } = useDesktopUpdate(desktop);
  if (build <= installed) return null;
  const mb = Math.max(1, Math.round(size / 1048576));
  return (
    <Card theme={theme} accent>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon name={phase === "ready" ? "CircleCheck" : "Download"} size={18} color={theme.colors.statusSuccess} />
        <T theme={theme} bold style={{ flex: 1 }}>{phase === "ready" || phase === "installing" ? tr`Bản mới đã sẵn sàng` : tr`Có bản Deskby mới`}</T>
        <T theme={theme} tone="muted" size={12}>{tr`bản `}{build}{size ? `, ${mb} MB` : ""}</T>
      </View>
      {notesFor(notes).split("\n").map((line) => <T key={line} theme={theme} tone="muted" size={13}>{line}</T>)}
      {phase === "loading" || phase === "waiting" ? <T theme={theme} tone="muted" size={13}>{phase === "waiting" ? tr`Mất kết nối ở ${percent}%, có mạng là tải tiếp` : tr`Đang chuẩn bị ${percent}%. Bạn cứ dùng tiếp.`}</T> : null}
      {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
      {phase === "ready" ? <T theme={theme} tone="muted" size={13}>{tr`Mất vài giây. Agent đang chạy tạm ngắt rồi tự làm tiếp.`}</T> : null}
      {phase === "ready" ? <Button theme={theme} kind="primary" label={tr`Khởi động lại để cập nhật`} onPress={() => { void desktop.restart(); }} /> : null}
      {phase === "installing" ? <T theme={theme} tone="muted" size={13}>{tr`Đang khởi động lại…`}</T> : null}
      {phase === "failed" ? <Button theme={theme} label={tr`Thử lại`} onPress={() => desktop.check()} /> : null}
    </Card>
  );
}

export function UpdateCard(props: { theme: Theme; hostId: string }) {
  return deskbyApp?.desktop?.update ? <DesktopCard theme={props.theme} /> : <InstallerCard {...props} />;
}

function InstallerCard({ theme, hostId }: { theme: Theme; hostId: string }) {
  const next = useAppUpdate(hostId);
  const { phase, percent, error } = useSyncExternalStore(updater?.subscribe ?? noSubscribe, updater?.snapshot ?? noState, noState);
  if (!next || !updater) return null;
  const busy = phase === "loading" || phase === "waiting";
  return (
    <Card theme={theme} accent>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon name={phase === "ready" ? "CircleCheck" : "Download"} size={18} color={theme.colors.statusSuccess} />
        <T theme={theme} bold style={{ flex: 1 }}>{phase === "ready" ? tr`Bản mới đã tải xong` : tr`Có bản Deskby mới`}</T>
        <T theme={theme} tone="muted" size={12}>{tr`bản `}{next.build}, {Math.round(next.size / 1048576)} MB</T>
      </View>
      {notesFor(next.notes).split("\n").map((line) => <T key={line} theme={theme} tone="muted" size={13}>{line}</T>)}
      {busy ? (
        <View style={{ gap: 6 }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.surface2, overflow: "hidden" }}><View style={{ height: 6, width: `${percent}%`, backgroundColor: theme.colors.accent }} /></View>
          <T theme={theme} tone="muted" size={13}>{phase === "waiting" ? tr`Mất kết nối ở ${percent}%, có mạng là tải tiếp` : tr`Đang tải ${percent}%. Bạn cứ dùng việc khác.`}</T>
        </View>
      ) : null}
      {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
      {busy ? <Button theme={theme} label={tr`Dừng tải`} onPress={() => updater.stop()} />
        : <Button theme={theme} kind="primary" label={phase === "ready" ? tr`Cài ngay` : percent ? tr`Tải tiếp từ ${percent}%` : tr`Tải bản mới`} onPress={() => { void (phase === "ready" ? updater.install() : updater.download()); }} />}
    </Card>
  );
}
