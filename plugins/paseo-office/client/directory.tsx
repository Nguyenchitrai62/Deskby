import { useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { getDirectory, type Ask, type DirectoryRoom, type View as OfficeView, type Visibility } from "../shared/office";
import type { Send } from "./data";
import { Avatar, Button, Card, Field, T, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

export const VISIBILITY: Record<Visibility, { icon: string; label: string; hint: string }> = {
  lan: { icon: "Wifi", get label() { return tr`Người cùng mạng thấy được`; }, get hint() { return tr`Ai cùng wifi hoặc mạng công ty với bạn sẽ thấy phòng này và xin vào.`; } },
  public: { icon: "Globe", get label() { return tr`Công khai`; }, get hint() { return tr`Ai mở được Deskby cũng thấy tên phòng và xin vào.`; } },
  hidden: { icon: "EyeOff", get label() { return tr`Ẩn`; }, get hint() { return tr`Không ai thấy. Chỉ vào được bằng link mời.`; } },
};

/** Thấy phòng là một chuyện, vào được hay không vẫn do chủ phòng duyệt từng người. */
export function VisibilityPicker({ theme, value, disabled, onChange }: { theme: Theme; value: Visibility; disabled?: boolean; onChange(next: Visibility): void }) {
  return (
    <View style={{ gap: 8 }}>
      <T theme={theme} bold size={14}>{tr`Ai thấy phòng này`}</T>
      {(Object.keys(VISIBILITY) as Visibility[]).map((v) => (
        <Pressable key={v} accessibilityRole="radio" accessibilityLabel={VISIBILITY[v].label} accessibilityState={{ checked: value === v }} disabled={disabled} onPress={() => { if (v !== value) onChange(v); }}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: value === v ? theme.colors.accent : theme.colors.border, backgroundColor: theme.colors.surface1, opacity: disabled ? 0.6 : 1 }}>
          <Icon name={VISIBILITY[v].icon} size={19} color={value === v ? theme.colors.statusSuccess : theme.colors.foregroundMuted} />
          <View style={{ flex: 1 }}><T theme={theme} bold size={14}>{VISIBILITY[v].label}</T><T theme={theme} tone="muted" size={12}>{VISIBILITY[v].hint}</T></View>
        </Pressable>
      ))}
      <T theme={theme} tone="muted" size={12}>{tr`Người xin vào luôn phải được bạn duyệt.`}</T>
    </View>
  );
}

/** Người đang xin vào phòng của mình. */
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
          <T theme={theme} tone="muted" size={13}>{tr`Xin vào "`}{ask.room}", {ask.near ? tr`cùng mạng với bạn` : tr`từ mạng khác`}{tr`. Tên do họ tự khai.`}</T>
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

/** Các phòng thấy được mà chưa ở trong. `first`: chưa có tài khoản, phải khai tên. */
export function FindRooms({ theme, hostId, first, waiting, send }: { theme: Theme; hostId: string; first: boolean; waiting: OfficeView["waiting"]; send: Send }) {
  const fetchRooms = useRpc(getDirectory);
  const found = useQuery({ queryKey: ["office", hostId, "directory"], queryFn: () => fetchRooms({}), refetchInterval: 20000, retry: false });
  const [picked, setPicked] = useState<DirectoryRoom | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [state, setState] = useState({ busy: false, error: "" });
  const rooms = found.data?.rooms ?? [];
  const ask = async (room: DirectoryRoom) => {
    setState({ busy: true, error: "" });
    try { await send({ type: "askIn", roomId: room.id, room: room.name, name, note }); setPicked(null); setNote(""); setState({ busy: false, error: "" }); void found.refetch(); } catch (e) { setState({ busy: false, error: messageOf(e) }); }
  };
  if (waiting) {
    return (
      <Card theme={theme} accent>
        <T theme={theme} bold>{tr`Đang chờ duyệt vào "`}{waiting.room}"</T>
        <T theme={theme} tone="muted" size={13}>{tr`Chủ phòng đồng ý là bạn vào được ngay, có báo tin. Bạn đóng app cũng được.`}</T>
        <View style={{ flexDirection: "row" }}><Button theme={theme} label={tr`Thôi, không xin nữa`} onPress={() => { void send({ type: "cancelAsk" }); }} /></View>
      </Card>
    );
  }
  if (!rooms.length) return first ? <T theme={theme} tone="muted" size={13}>{found.isLoading ? tr`Đang tìm phòng cùng mạng...` : tr`Chưa thấy phòng nào cùng mạng. Bạn có thể dán link mời bên dưới.`}</T> : null;
  return (
    <View style={{ gap: 6 }}>
      <T theme={theme} tone="muted" bold size={12} style={{ paddingHorizontal: first ? 0 : 12, paddingTop: 6 }}>{tr`Phòng bạn có thể xin vào`}</T>
      {rooms.map((r) => (
        <View key={r.id} style={{ gap: 10, paddingHorizontal: first ? 0 : 12, paddingVertical: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Icon name={r.near ? "Wifi" : "Globe"} size={20} color={theme.colors.foregroundMuted} />
            <View style={{ flex: 1 }}><T theme={theme} bold numberOfLines={1}>{r.name}</T><T theme={theme} tone="muted" size={13} numberOfLines={1}>{r.by}, {r.people}{tr` người`}</T></View>
            {r.asked ? <T theme={theme} tone="muted" size={13}>{tr`Chờ duyệt`}</T> : <Button theme={theme} label={tr`Xin vào`} disabled={state.busy} onPress={() => { setState({ busy: false, error: "" }); setPicked(picked?.id === r.id ? null : r); }} />}
          </View>
          {picked?.id === r.id ? (
            <View style={{ gap: 10 }}>
              {first ? <Field theme={theme} label={tr`Tên của bạn`} autoCapitalize="words" value={name} onChangeText={setName} /> : null}
              <Field theme={theme} label={tr`Lời nhắn cho chủ phòng (không bắt buộc)`} autoCapitalize="sentences" value={note} onChangeText={setNote} />
              {state.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{state.error}</T> : null}
              <Button theme={theme} kind="primary" label={tr`Gửi lời xin`} disabled={state.busy || (first && !name.trim())} onPress={() => { void ask(r); }} />
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}
