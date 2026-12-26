import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Linking, Platform, View } from "react-native";
import { deviceSettings } from "../shared/device";
import { getPairLink } from "../shared/work";
import { officeApp } from "./app-update";
import { Button, Card, IconButton, T, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

/** Chỉ hiện trong app Paseo gốc trên điện thoại: chuyển kết nối sang app Office cùng máy bằng một lần bấm. */
export function PairCard({ theme }: { theme: Theme }) {
  const link = useRpc(getPairLink);
  const device = useSettings(deviceSettings);
  const toast = useToast();
  const [state, setState] = useState({ busy: false, copied: false, error: "" });
  if (officeApp || Platform.OS !== "android" || device.status !== "ready" || device.values.pairHidden) return null;
  const pair = async () => {
    setState({ busy: true, copied: false, error: "" });
    try {
      const { url } = await link({});
      await copyText(url);
      setState({ busy: false, copied: true, error: "" });
      await Linking.openURL(`paseo:///${url.slice(url.indexOf("#"))}`);
    } catch (e) { setState((s) => ({ ...s, busy: false, error: messageOf(e) })); }
  };
  return (
    <Card theme={theme} accent>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon name="Smartphone" size={18} color={theme.colors.statusSuccess} />
        <T theme={theme} bold style={{ flex: 1 }}>{tr`Chuyển sang app Deskby`}</T>
        <IconButton theme={theme} icon="X" label={tr`Ẩn thẻ này`} onPress={() => { device.save({ ...device.values, pairHidden: true }, device.revision).catch((e: unknown) => toast.error(messageOf(e))); }} />
      </View>
      <T theme={theme} tone="muted" size={13}>{tr`Đã cài app Deskby trên điện thoại này thì bấm nút dưới. Điện thoại hỏi mở bằng gì, chọn Deskby.`}</T>
      {state.copied ? <T theme={theme} size={13}>{tr`Deskby chưa tự nối? Link đã được chép sẵn: mở Deskby, bấm Dán link ghép rồi dán vào. Đừng gửi link này cho ai.`}</T> : null}
      {state.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{state.error}</T> : null}
      <Button theme={theme} kind="primary" icon="Link" label={state.busy ? tr`Đang tạo link...` : tr`Ghép app Deskby`} disabled={state.busy} onPress={() => { void pair(); }} />
    </Card>
  );
}
