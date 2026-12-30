import { useRpc } from "@getpaseo/plugin/client";
import { copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { getDevices, type DeviceRequest, type DeskbyState } from "../shared/deskby";
import type { Send } from "./data";
import { Button, Card, Field, T, messageOf, shortTime, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

/** Máy khác đang xin dùng tài khoản phòng của mình. */
export function DeviceCard({ theme, request, send }: { theme: Theme; request: DeviceRequest; send: Send }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const answer = (accept: boolean) => { setBusy(true); send({ type: "answerDevice", requestId: request.id, accept }).catch((e) => { setBusy(false); toast.error(messageOf(e)); }); };
  const { merge } = request;
  return (
    <Card theme={theme} accent>
      <T theme={theme} bold>{tr`Cho "${request.label}" dùng tài khoản của bạn?`}</T>
      <T theme={theme} tone="muted" size={13}>{tr`Chỉ đồng ý nếu chính bạn vừa nhập mã ở máy đó. Máy đó sẽ đọc và nhắn được bằng tên bạn.`}</T>
      {merge ? <T theme={theme}>{tr`Máy đó đang dùng tài khoản ${merge.name}, ở ${merge.rooms} phòng. Hai tài khoản sẽ gộp làm một, dùng tên "${merge.keep}", và không tách lại được.`}</T> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button theme={theme} kind="primary" icon="Check" label={merge ? tr`Đồng ý gộp` : tr`Đồng ý`} disabled={busy} onPress={() => answer(true)} />
        <Button theme={theme} kind="danger" label={tr`Từ chối`} disabled={busy} onPress={() => answer(false)} />
      </View>
    </Card>
  );
}

/** Tên, thiết bị và máy chủ. Mọi thứ ở đây chỉ thuộc phần phòng. */
export function Account({ theme, host, state, url, hostId, send, onLeft }: { theme: Theme; host: string; state: DeskbyState; url: string; hostId: string; send: Send; onLeft(): void }) {
  const { me } = state;
  const [name, setName] = useState(me.name);
  const [made, setMade] = useState<{ code: string; link: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const fetchDevices = useRpc(getDevices);
  const devices = useQuery({ queryKey: ["deskby", hostId, "devices"], queryFn: () => fetchDevices({}) }).data?.devices ?? [];
  const toast = useToast();
  const run = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await work(); if (done) toast.show(done); } catch (e) { toast.error(messageOf(e)); }
    setBusy(false);
  };
  const canRename = !busy && !!name.trim() && name.trim() !== me.name;
  const rename = () => { void run(() => send({ type: "renameMe", name }), tr`Đã lưu`); };
  return (
    <>
      <Card theme={theme}>
        <Field theme={theme} label={tr`Tên của bạn trong các phòng`} autoCapitalize="words" hint={tr`Mã của bạn: #${me.tag}. Phòng chỉ hiện mã khi có người trùng tên.`} value={name} onChangeText={setName} onSubmitEditing={() => { if (canRename) rename(); }} />
        {canRename ? <View style={{ flexDirection: "row" }}><Button theme={theme} kind="primary" label={tr`Đổi tên`} onPress={rename} /></View> : null}
      </Card>
      <Card theme={theme}>
        <T theme={theme} bold>{tr`Thiết bị (${devices.length}/${me.maxDevices})`}</T>
        <T theme={theme} tone="muted" size={13}>{tr`Tài khoản này được lưu trên máy ${host}; điện thoại nối vào máy đó dùng chung nên không hiện riêng ở đây. Thấy máy lạ thì gỡ ngay.`}</T>
        {devices.map((d) => (
          <View key={d.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
            <View style={{ flex: 1 }}><T theme={theme} numberOfLines={1}>{d.label}</T><T theme={theme} tone="muted" size={12}>{d.current ? tr`Máy này` : tr`Dùng lần cuối ${shortTime(d.seen)}`}</T></View>
            {d.current ? null : <Button theme={theme} kind="danger" label={tr`Gỡ`} disabled={busy} onPress={() => { void run(() => send({ type: "removeDevice", deviceId: d.id })); }} />}
          </View>
        ))}
        {made ? (
          <>
            <T theme={theme}>{tr`Ở máy kia, mở mục Phòng, nhập địa chỉ ${url.replace(/^https?:\/\//, "")}, chọn "Rồi, thêm máy này" rồi nhập mã:`}</T>
            <T theme={theme} bold size={28} selectable style={{ textAlign: "center", letterSpacing: 3 }}>{made.code}</T>
            <T theme={theme} tone="muted" size={13}>{tr`Mã dùng một lần, hết hạn sau 10 phút. Xong quay lại đây bấm đồng ý. Muốn mời người khác thì dùng link mời của phòng, đừng gửi mã này.`}</T>
            <Button theme={theme} icon="Copy" label={tr`Chép link để mở ở máy kia`} onPress={() => { void copyText(made.link).then(() => toast.show(tr`Đã chép link`, { variant: "success" })); }} />
          </>
        ) : <View style={{ flexDirection: "row" }}><Button theme={theme} icon="Plus" label={tr`Thêm thiết bị`} disabled={busy} onPress={() => { void run(async () => { const r = await send({ type: "deviceCode" }); setMade({ code: r.code!, link: r.link! }); }); }} /></View>}
      </Card>
      <Card theme={theme}>
        <T theme={theme} bold>{tr`Máy chủ phòng`}</T>
        <T theme={theme} tone="muted" selectable>{url.replace(/^https?:\/\//, "")}</T>
        <T theme={theme} tone="muted" size={13}>{leaving && devices.length < 2 ? tr`Lần sau nhập lại địa chỉ máy chủ từ chính máy này, Deskby sẽ tự nhận ra thiết bị và vào lại tài khoản của bạn.` : tr`Mỗi lúc app dùng một máy chủ. Rời máy chủ thì tài khoản vẫn còn ở các máy khác.`}</T>
        <View style={{ flexDirection: "row" }}><Button theme={theme} kind="danger" icon="LogOut" label={leaving ? tr`Bấm lần nữa để rời máy chủ` : tr`Đổi máy chủ`} disabled={busy} onPress={() => { if (!leaving) setLeaving(true); else void run(async () => { await send({ type: "leaveServer" }); onLeft(); }); }} /></View>
      </Card>
    </>
  );
}
