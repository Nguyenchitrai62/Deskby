import { useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { getDirectory, type Ask, type DirectoryRoom, type DeskbyState, type Visibility } from "../shared/deskby";
import type { Send } from "./data";
import { useSameName } from "./same-name";
import { Avatar, Button, Card, Field, T, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

export const VISIBILITY: Record<Visibility, { icon: string; label: string; hint: string }> = {
  open: { icon: "Globe", get label() { return tr`Mở`; }, get hint() { return tr`Ai trong máy chủ cũng thấy và vào được ngay. Agent ở đây chỉ trả lời, không sửa mã.`; } },
  ask: { icon: "UserCheck", get label() { return tr`Cần duyệt`; }, get hint() { return tr`Ai trong máy chủ cũng thấy, xin vào thì admin phòng đồng ý.`; } },
  hidden: { icon: "EyeOff", get label() { return tr`Ẩn`; }, get hint() { return tr`Không ai thấy. Chỉ vào được bằng link mời.`; } },
};

export function VisibilityPicker({ theme, value, disabled, onChange }: { theme: Theme; value: Visibility; disabled?: boolean; onChange(next: Visibility): void }) {
  return (
    <View style={{ gap: 8 }}>
      <T theme={theme} bold size={14}>{tr`Kiểu phòng`}</T>
      {(Object.keys(VISIBILITY) as Visibility[]).map((v) => (
        <Pressable key={v} accessibilityRole="radio" accessibilityLabel={VISIBILITY[v].label} accessibilityState={{ checked: value === v }} disabled={disabled} onPress={() => { if (v !== value) onChange(v); }}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: value === v ? theme.colors.accent : theme.colors.border, backgroundColor: theme.colors.surface1, opacity: disabled ? 0.6 : 1 }}>
          <Icon name={VISIBILITY[v].icon} size={19} color={value === v ? theme.colors.statusSuccess : theme.colors.foregroundMuted} />
          <View style={{ flex: 1 }}><T theme={theme} bold size={14}>{VISIBILITY[v].label}</T><T theme={theme} tone="muted" size={12}>{VISIBILITY[v].hint}</T></View>
        </Pressable>
      ))}
    </View>
  );
}

/** Người đang xin vào phòng mình làm admin. Luôn kèm mã tài khoản để không nhầm người trùng tên. */
export function AskCard({ theme, ask, send }: { theme: Theme; ask: Ask; send: Send }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const answer = (accept: boolean) => { setBusy(true); send({ type: "answerAsk", askId: ask.id, accept }).catch((e) => { setBusy(false); toast.error(messageOf(e)); }); };
  return (
    <Card theme={theme} accent>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Avatar theme={theme} id={ask.name} name={ask.name} size={36} />
        <View style={{ flex: 1 }}>
          <T theme={theme} bold numberOfLines={1}>{ask.name}</T>
          <T theme={theme} tone="muted" size={13}>{tr`Xin vào "${ask.room}". Tên do họ tự đặt.`}</T>
        </View>
      </View>
      {ask.note ? <T theme={theme}>{ask.note}</T> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button theme={theme} kind="primary" icon="Check" label={tr`Cho vào`} disabled={busy} onPress={() => answer(true)} />
        <Button theme={theme} kind="danger" label={tr`Từ chối`} disabled={busy} onPress={() => answer(false)} />
      </View>
    </Card>
  );
}

/** Các phòng khác trong máy chủ mà mình chưa ở trong. */
export function FindRooms({ theme, hostId, me, send, onRoom, card }: { theme: Theme; hostId: string; me: DeskbyState["me"]; send: Send; onRoom(id: number, name: string): void; card?: boolean }) {
  const fetchRooms = useRpc(getDirectory);
  const found = useQuery({ queryKey: ["deskby", hostId, "directory"], queryFn: () => fetchRooms({}), refetchInterval: 20000, retry: false, enabled: !me.locked });
  const [picked, setPicked] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [password, setPassword] = useState("");
  const [state, setState] = useState({ busy: false, error: "" });
  const { enter, modal } = useSameName(theme);
  const rename = (name: string) => send({ type: "renameMe", name });
  const run = async (work: () => Promise<unknown>) => {
    setState({ busy: true, error: "" });
    try { await work(); setState({ busy: false, error: "" }); void found.refetch(); } catch (e) { setState({ busy: false, error: messageOf(e) }); }
  };
  const join = (r: DirectoryRoom) => run(async () => { if (await enter(me.name, ({ keepName }) => send({ type: "join", roomId: r.id, keepName }), rename)) onRoom(r.id, r.name); });
  const ask = (r: DirectoryRoom) => run(async () => { if (await enter(me.name, ({ keepName }) => send({ type: "askIn", roomId: r.id, note, keepName }), rename)) { setPicked(null); setNote(""); } });
  const error = state.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert" style={{ paddingHorizontal: 12 }}>{state.error}</T> : null;
  const unlock = () => { void run(() => send({ type: "unlock", password })); };
  if (me.locked) return (
    <View style={{ gap: 10, padding: 12 }}>
      <T theme={theme} tone="muted" size={13}>{tr`Bạn vào bằng link mời nên chỉ thấy phòng được mời. Có mật khẩu máy chủ thì nhập để xem các phòng khác.`}</T>
      <Field theme={theme} label={tr`Mật khẩu máy chủ`} secureTextEntry value={password} onChangeText={setPassword} onSubmitEditing={() => { if (password) unlock(); }} />
      {error}
      <Button theme={theme} label={tr`Xem các phòng khác`} disabled={state.busy || !password} onPress={unlock} />
    </View>
  );
  const rooms = found.data?.rooms ?? [];
  if (!rooms.length) return modal;
  const rows = rooms.map((r) => (
    <View key={r.id} style={{ gap: 10, paddingHorizontal: 8, paddingVertical: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 36, alignItems: "center" }}><Icon name={VISIBILITY[r.kind].icon} size={18} color={theme.colors.foregroundMuted} /></View>
        <View style={{ flex: 1 }}><T theme={theme} bold numberOfLines={1}>{r.name}</T><T theme={theme} tone="muted" size={13} numberOfLines={1}>{tr`${r.people} người, ${r.by}`}</T></View>
        {r.asked ? <Button theme={theme} small label={tr`Đang chờ duyệt`} disabled={state.busy} onPress={() => setPicked(picked === r.id ? null : r.id)} />
          : r.kind === "open" ? <Button theme={theme} small kind="primary" label={tr`Vào`} disabled={state.busy} onPress={() => { void join(r); }} />
            : <Button theme={theme} small label={tr`Xin vào`} disabled={state.busy} onPress={() => { setState({ busy: false, error: "" }); setPicked(picked === r.id ? null : r.id); }} />}
      </View>
      {picked !== r.id ? null : r.asked ? (
        <Button theme={theme} label={tr`Thôi, không xin nữa`} disabled={state.busy} onPress={() => { void run(() => send({ type: "cancelAsk", roomId: r.id })); setPicked(null); }} />
      ) : (
        <View style={{ gap: 10 }}>
          <Field theme={theme} label={tr`Lời nhắn cho admin phòng (không bắt buộc)`} autoCapitalize="sentences" value={note} onChangeText={setNote} onSubmitEditing={() => { void ask(r); }} />
          <Button theme={theme} kind="primary" label={tr`Gửi lời xin`} disabled={state.busy} onPress={() => { void ask(r); }} />
        </View>
      )}
    </View>
  ));
  return (
    <View style={{ gap: card ? 8 : 0 }}>
      <T theme={theme} tone="muted" bold size={12} style={card ? undefined : { paddingHorizontal: 12, paddingTop: 18, paddingBottom: 4 }}>{tr`Phòng khác trong máy chủ`}</T>
      {card ? <Card theme={theme} flush>{rows}</Card> : rows}
      {error}
      {modal}
    </View>
  );
}
