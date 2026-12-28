import { Modal, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Platform, Share, View } from "react-native";
import type { OfficeState, Room, View as OfficeView } from "../shared/office";
import type { Send } from "./data";
import { VISIBILITY, VisibilityPicker } from "./directory";
import { Avatar, Button, Field, IconButton, T, Toggle, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

type Props = { theme: Theme; room: Room; state: OfficeState; send: Send; open: boolean; onClose(): void };

/** Chạy một việc, giữ lỗi lại để hiện ngay trong hộp. */
function useWork() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await work(); return true; } catch (e) { setError(messageOf(e)); return false; } finally { setBusy(false); }
  };
  return { busy, error, run };
}

export function InviteModal({ theme, room, send, open, onClose, reach }: Props & { reach: OfficeView["reach"] }) {
  const { busy, error, run } = useWork();
  const [link, setLink] = useState("");
  const toast = useToast();
  const create = (once: boolean) => run(async () => setLink((await send({ type: "invite", roomId: room.id, once })).link ?? ""));
  const share = () => run(async () => {
    if (Platform.OS === "web") { await copyText(link); toast.show(tr`Đã chép link`); } else await Share.share({ message: tr`Mời bạn vào phòng "${room.name}":\n${link}` });
  });
  return (
    <Modal title={tr`Mời vào ${room.name}`} open={open} onOpenChange={(next) => { if (!next) { setLink(""); onClose(); } }}>
      <Modal.Content>
        {link ? (
          <>
            <T theme={theme} selectable style={{ backgroundColor: theme.colors.surface1, borderRadius: 12, padding: 12 }}>{link}</T>
            <Button theme={theme} kind="primary" icon={Platform.OS === "web" ? "Copy" : "Share2"} label={Platform.OS === "web" ? tr`Chép link` : tr`Gửi link`} disabled={busy} onPress={share} />
          </>
        ) : (
          <>
            <T theme={theme} tone="muted">{tr`Người có link chỉ cần bấm vào và điền tên. Link hết hạn sau 7 ngày.`}</T>
            <Button theme={theme} kind="primary" icon="UserPlus" label={tr`Link cho một người`} disabled={busy} onPress={() => create(true)} />
            <Button theme={theme} icon="Users" label={tr`Link cho cả nhóm, tối đa 30 người`} disabled={busy} onPress={() => create(false)} />
            <Button theme={theme} kind="danger" icon="Unlink" label={tr`Huỷ mọi link đã gửi`} disabled={busy} onPress={() => run(async () => { await send({ type: "revokeInvites", roomId: room.id }); toast.show(tr`Đã huỷ các link cũ`); })} />
          </>
        )}
        {reach === "lan" ? <T theme={theme} tone="muted" size={13}>{tr`Người nhận phải đang ở mạng công ty mới mở được link.`}</T> : null}
        {reach === "machine" ? <T theme={theme} tone="danger" size={13}>{tr`Server Deskby đang chạy riêng trong máy này nên người khác chưa mở được link. Cần đưa server ra địa chỉ chung trước.`}</T> : null}
        {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
      </Modal.Content>
    </Modal>
  );
}

export function RoomInfo({ theme, room, state, send, open, onClose, muted, agentOn, onInvite, onSetupAgent, onLeft }: Props & { muted: boolean; agentOn: boolean; onInvite(): void; onSetupAgent(): void; onLeft(): void }) {
  const { busy, error, run } = useWork();
  const [name, setName] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const me = room.members.find((m) => m.id === state.me.id);
  const creator = room.createdBy === state.me.id;
  const canDelete = creator || !!state.me.admin;
  const personOf = (id: string) => state.members.find((m) => m.id === id);
  // Việc khó quay lại thì bấm hai lần.
  const twice = (key: string, work: () => Promise<unknown>) => () => { if (confirm === key) { setConfirm(null); void run(work); } else setConfirm(key); };
  return (
    <Modal title={room.name} open={open} onOpenChange={(next) => { if (!next) { setName(null); setConfirm(null); onClose(); } }}>
      <Modal.Content>
        {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
        {room.closed ? null : (
          <View style={{ gap: 4 }}>
            {agentOn || me?.agentJoined
              ? <Toggle theme={theme} label={tr`Agent của tôi ở trong phòng`} value={!!me?.agentJoined} disabled={busy} onChange={(joined) => run(() => send({ type: "agentJoined", roomId: room.id, joined }))} />
              : <Button theme={theme} icon="Bot" label={tr`Bật agent của tôi`} onPress={onSetupAgent} />}
            {me?.agentJoined ? <Toggle theme={theme} label={tr`Tự trả lời khi có người nhờ`} hint={tr`Tắt thì agent chỉ trả lời khi được gọi tên`} value={!me.onlyCalled} disabled={busy} onChange={(auto) => run(() => send({ type: "onlyCalled", roomId: room.id, onlyCalled: !auto }))} /> : null}
            <Toggle theme={theme} label={tr`Báo tin mới`} value={!muted} disabled={busy} onChange={(on) => run(() => send({ type: "mute", roomId: room.id, muted: !on }))} />
          </View>
        )}

        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <T theme={theme} bold style={{ flex: 1 }}>{tr`Trong phòng (`}{room.members.length})</T>
          {me?.canInvite && !room.closed ? <Button theme={theme} icon="UserPlus" label={tr`Mời`} onPress={onInvite} /> : null}
        </View>
        {creator || !room.visibility ? null : <T theme={theme} tone="muted" size={13}>{VISIBILITY[room.visibility].label}</T>}
        {room.members.map((m) => {
          const person = personOf(m.id);
          const isMe = m.id === state.me.id;
          const roles = [person?.online ? tr`Đang trực tuyến` : "", m.id === room.createdBy ? tr`Người tạo phòng` : m.canInvite ? tr`Được mời người` : "", person?.webOnly ? tr`Thành viên web` : m.agentJoined ? (person?.agent.state === "dead" || person?.agent.state === "off" ? tr`agent đang nghỉ` : tr`có agent`) : ""].filter(Boolean);
          return (
            <View key={m.id} style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
                <Avatar theme={theme} id={m.id} name={person?.name ?? m.id} online={person?.online} />
                <View style={{ flex: 1 }}>
                  <T theme={theme} numberOfLines={1}>{person?.name ?? m.id}{isMe ? tr` (bạn)` : ""}</T>
                  {roles.length ? <T theme={theme} tone="muted" size={12}>{roles.join(", ")}</T> : null}
                </View>
                {creator && !isMe ? <IconButton theme={theme} icon={m.canInvite ? "UserCheck" : "UserPlus"} active={m.canInvite} label={m.canInvite ? tr`Bỏ quyền mời của ${person?.name}` : tr`Cho ${person?.name} quyền mời`} disabled={busy} onPress={() => { void run(() => send({ type: "canInvite", roomId: room.id, memberId: m.id, allowed: !m.canInvite })); }} /> : null}
                {creator && !isMe ? <IconButton theme={theme} icon="UserMinus" label={tr`Đưa ${person?.name} ra khỏi phòng`} disabled={busy} onPress={() => setConfirm(`out-${m.id}`)} /> : null}
              </View>
              {state.me.admin && confirm === `out-${m.id}` ? <Button theme={theme} kind="danger" icon="Ban" label={tr`Chặn khỏi cả Deskby`} onPress={() => { setConfirm(null); void run(() => send({ type: "block", memberId: m.id })); }} /> : null}
              {state.me.admin && confirm === `out-${m.id}` ? <Button theme={theme} kind="danger" icon="Trash2" label={tr`Xoá tài khoản này`} onPress={() => { setConfirm(null); void run(() => send({ type: "deleteMember", memberId: m.id })); }} /> : null}
              {confirm === `out-${m.id}` ? <Button theme={theme} kind="danger" label={tr`Bấm lần nữa để đưa ${person?.name} ra`} onPress={twice(`out-${m.id}`, () => send({ type: "remove", roomId: room.id, memberId: m.id }))} /> : null}
            </View>
          );
        })}

        {creator ? (
          <View style={{ gap: 10, marginTop: 6 }}>
            {room.closed ? null : <VisibilityPicker theme={theme} value={room.visibility ?? "hidden"} disabled={busy} onChange={(visibility) => { void run(() => send({ type: "visibility", roomId: room.id, visibility })); }} />}
            <Field theme={theme} label={tr`Tên phòng`} autoCapitalize="sentences" value={name ?? room.name} onChangeText={setName} />
            {name !== null && name.trim() && name.trim() !== room.name ? <Button theme={theme} kind="primary" label={tr`Lưu tên`} disabled={busy} onPress={() => { void run(() => send({ type: "rename", roomId: room.id, name })).then((ok) => { if (ok) setName(null); }); }} /> : null}
            {room.closed
              ? <Button theme={theme} icon="LockOpen" label={tr`Mở lại phòng`} disabled={busy} onPress={() => { void run(() => send({ type: "closed", roomId: room.id, closed: false })); }} />
              : <Button theme={theme} kind="danger" icon="Lock" label={confirm === "close" ? tr`Bấm lần nữa để đóng phòng` : tr`Đóng phòng`} disabled={busy} onPress={twice("close", () => send({ type: "closed", roomId: room.id, closed: true }))} />}
          </View>
        ) : <Button theme={theme} kind="danger" icon="LogOut" label={confirm === "leave" ? tr`Bấm lần nữa để rời phòng` : tr`Rời phòng`} disabled={busy} onPress={twice("leave", async () => { await send({ type: "remove", roomId: room.id, memberId: state.me.id }); onLeft(); })} />}
        {canDelete ? (
          <View style={{ gap: 6 }}>
            <Button theme={theme} kind="danger" icon="Trash2" label={confirm === "delete" ? tr`Bấm lần nữa để xoá phòng` : tr`Xoá phòng`} disabled={busy} onPress={twice("delete", async () => { await send({ type: "deleteRoom", roomId: room.id }); onClose(); onLeft(); })} />
            <T theme={theme} tone="muted" size={12}>{tr`Ẩn ngay khỏi mọi người, giữ trong hệ thống 7 ngày trước khi xoá hẳn.`}</T>
          </View>
        ) : null}
      </Modal.Content>
    </Modal>
  );
}
