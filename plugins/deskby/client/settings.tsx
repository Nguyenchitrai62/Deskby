import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { View } from "react-native";
import { Card, ContentSheet, T, Toggle, messageOf, scrollPageBackground, type Theme } from "./ui";
import { useWork } from "./work-data";
import { tr } from "../shared/text.ts";

/** Công tắc tự mở cùng Windows. Máy không hỗ trợ thì không hiện. */
export function StartupToggle({ theme, hostId }: { theme: Theme; hostId: string }) {
  const { view, act } = useWork(hostId);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!view?.startup) return null;
  const change = (on: boolean) => { setBusy(true); act({ type: "startup", on }).catch((e) => toast.error(messageOf(e))).finally(() => setBusy(false)); };
  return <Toggle theme={theme} label={tr`Mở Deskby cùng Windows`} hint={tr`Máy tính khởi động lại, đăng nhập xong là agent, lịch và điện thoại dùng tiếp được`} value={view.startup.on} disabled={busy} onChange={change} />;
}

export function DeskbySettings({ theme, host, layout }: PluginSurfaceProps) {
  const { view, act } = useWork(host.id);
  const toast = useToast();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: scrollPageBackground(theme, layout.compact) }} contentContainerStyle={{ padding: 16, maxWidth: 680, width: "100%", alignSelf: "center" }}>
      <ContentSheet theme={theme} compact={layout.compact} gap={16}>
        <Card theme={theme}>
          <T theme={theme} bold>{tr`Máy `}{host.label}</T>
          {view && !view.startup ? <T theme={theme} tone="muted" size={13}>{tr`Máy này không đặt tự mở được từ đây.`}</T> : null}
          <StartupToggle theme={theme} hostId={host.id} />
          {view ? <Toggle theme={theme} label={tr`Tự chạy tiếp khi hết hạn mức`} hint={tr`Áp dụng cho mọi chat trên máy này`} value={view.resume.enabled} onChange={(enabled) => { act({ type: "autoResume", enabled }).catch((e) => toast.error(messageOf(e))); }} /> : null}
        </Card>
        <View><T theme={theme} tone="muted" size={13}>{tr`Quyền của agent trong phòng chỉnh ở Deskby, mục Agent của tôi.`}</T></View>
      </ContentSheet>
    </ScrollView>
  );
}
