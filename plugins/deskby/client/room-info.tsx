import { Modal, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Platform, Share, View } from "react-native";
import type { DeskbyState, Room, View as DeskbyView } from "../shared/deskby";
import type { Send } from "./data";
import { VISIBILITY, VisibilityPicker } from "./directory";
import { Avatar, Button, Field, IconButton, T, Toggle, messageOf, shortTime, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

type Props = { theme: Theme; room: Room; state: DeskbyState; send: Send; open: boolean; onClose(): void };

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

/** Phòng ẩn: mỗi người một link dùng một lần. Phòng khác: địa chỉ phòng, gửi cho bao nhiêu người cũng được. */
export function InviteModal({ theme, room, send, open, onClose, reach, url }: Props & { reach: DeskbyView["reach"]; url: string }) {
  const { busy, error, run } = useWork();
  const [links, setLinks] = useState<string[]>([]);
  const [count, setCount] = useState("1");
  const toast = useToast();
  const hidden = room.visibility === "hidden";
  const address = room.link ?? `${url}/#phong-${room.id}`;
  const share = (text: string) => run(async () => {
    if (Platform.OS === "web") { await copyText(text); toast.show(tr`Đã chép link`, { variant: "success" }); } else await Share.share({ message: tr`Mời bạn vào phòng "${room.name}":\n${text}` });
  });
  const shareButton = (text: string, label: string) => <Button theme={theme} kind="primary" icon={Platform.OS === "web" ? "Copy" : "Share2"} label={label} disabled={busy} onPress={() => { void share(text); }} />;
  const n = Number(count);
  return (
    <Modal title={tr`Mời vào ${room.name}`} open={open} onOpenChange={(next) => { if (!next) { setLinks([]); setCount("1"); onClose(); } }}>
      <Modal.Content>
        {!hidden ? (
          <>
            <T theme={theme} tone="muted">{room.visibility === "open" ? tr`Gửi địa chỉ phòng cho ai cũng được. Người mới cần thêm mật khẩu máy chủ, nếu máy chủ có đặt.` : tr`Gửi địa chỉ phòng cho ai cũng được. Họ xin vào, admin phòng đồng ý.`}</T>
            <T theme={theme} selectable style={{ backgroundColor: theme.colors.surface1, borderRadius: 12, padding: 12 }}>{address}</T>
            {shareButton(address, tr`Chép địa chỉ phòng`)}
          </>
        ) : links.length ? (
          <>
            <T theme={theme} tone="muted">{tr`Gửi mỗi người một link. Link chỉ hiện một lần.`}</T>
            {links.map((l) => <T key={l} theme={theme} size={13} selectable style={{ backgroundColor: theme.colors.surface1, borderRadius: 12, padding: 12 }}>{l}</T>)}
            {shareButton(links.join("\n"), links.length > 1 ? tr`Chép tất cả` : tr`Chép link`)}
          </>
        ) : (
          <>
            <T theme={theme} tone="muted">{tr`Mỗi link chỉ dùng cho một người, hết hạn sau 7 ngày. Người nhận bấm vào và đặt tên là vào được, không cần mật khẩu máy chủ.`}</T>
            <Field theme={theme} label={tr`Mời mấy người`} keyboardType="number-pad" value={count} onChangeText={setCount} />
            <Button theme={theme} kind="primary" icon="UserPlus" label={tr`Tạo link`} disabled={busy || !Number.isInteger(n) || n < 1 || n > 20} onPress={() => { void run(async () => setLinks((await send({ type: "invite", roomId: room.id, count: n })).links ?? [])); }} />
          </>
        )}
        {reach === "lan" ? <T theme={theme} tone="muted" size={13}>{tr`Người nhận phải đang ở mạng công ty mới mở được link.`}</T> : null}
        {reach === "machine" ? <T theme={theme} tone="danger" size={13}>{tr`Server Deskby đang chạy riêng trong máy này nên người khác chưa mở được link. Cần đưa server ra địa chỉ chung trước.`}</T> : null}
        {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
      </Modal.Content>
    </Modal>
  );
}

export function RoomInfo({ theme, room, state, send, open, onClose, onInvite, onLeft }: Props & { onInvite(): void; onLeft(): void }) {
  const { busy, error, run } = useWork();
  const [name, setName] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const me = room.members.find((m) => m.id === state.me.id);
  const keeper = room.createdBy === state.me.id;
  const canDelete = keeper || !!state.me.admin;
  const personOf = (id: string) => state.members.find((m) => m.id === id);
  // Việc khó quay lại thì bấm hai lần.
  const twice = (key: string, work: () => Promise<unknown>) => () => { if (confirm === key) { setConfirm(null); void run(work); } else setConfirm(key); };
  return (
    <Modal title={room.name} open={open} onOpenChange={(next) => { if (!next) { setName(null); setConfirm(null); onClose(); } }}>
      <Modal.Content>
        {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
        {room.closed ? null : (
          <View style={{ gap: 4 }}>
            {me?.agentJoined ? <Toggle theme={theme} label={tr`Tự trả lời khi có người nhờ`} hint={tr`Tắt thì agent chỉ trả lời khi được gọi tên`} value={!me.onlyCalled} disabled={busy} onChange={(auto) => run(() => send({ type: "onlyCalled", roomId: room.id, onlyCalled: !auto }))} /> : null}
            <Toggle theme={theme} label={tr`Báo tin mới`} value={!room.muted} disabled={busy} onChange={(on) => run(() => send({ type: "mute", roomId: room.id, muted: !on }))} />
          </View>
        )}

        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <T theme={theme} bold style={{ flex: 1 }}>{tr`Trong phòng (`}{room.members.length})</T>
          {(room.admin || room.visibility !== "hidden") && !room.closed ? <Button theme={theme} icon="UserPlus" label={tr`Mời`} onPress={onInvite} /> : null}
        </View>
        {room.admin ? null : <T theme={theme} tone="muted" size={13}>{VISIBILITY[room.visibility].label}. {VISIBILITY[room.visibility].hint}</T>}
        {room.members.map((m) => {
          const person = personOf(m.id);
          const isMe = m.id === state.me.id;
          // Admin khác thì chỉ người giữ phòng động tới được.
          const canManage = room.admin && !isMe && m.id !== room.createdBy && (!m.admin || keeper);
          const roles = [person?.online ? tr`Đang trực tuyến` : "", m.admin ? tr`Admin` : "", person?.webOnly ? tr`Chỉ dùng trên web` : m.agentJoined ? (person?.agent.state === "dead" || person?.agent.state === "off" ? tr`agent đang nghỉ` : tr`có agent`) : ""].filter(Boolean);
          return (
            <View key={m.id} style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
                <Avatar theme={theme} id={m.id} name={m.name} online={person?.online} />
                <View style={{ flex: 1 }}>
                  <T theme={theme} numberOfLines={1}>{m.name}{isMe ? tr` (bạn)` : ""}</T>
                  {roles.length ? <T theme={theme} tone="muted" size={12}>{roles.join(", ")}</T> : null}
                </View>
                {canManage ? <IconButton theme={theme} icon="ShieldCheck" active={m.admin} label={m.admin ? tr`Thôi cho ${m.name} làm admin` : tr`Cho ${m.name} làm admin`} disabled={busy} onPress={() => { void run(() => send({ type: "roomAdmin", roomId: room.id, memberId: m.id, admin: !m.admin })); }} /> : null}
                {canManage ? <IconButton theme={theme} icon="UserMinus" label={tr`Mời ${m.name} ra khỏi phòng`} disabled={busy} onPress={() => setConfirm(`out-${m.id}`)} /> : null}
              </View>
              {state.me.admin && confirm === `out-${m.id}` ? <Button theme={theme} kind="danger" icon="Ban" label={tr`Chặn khỏi cả Deskby`} onPress={() => { setConfirm(null); void run(() => send({ type: "block", memberId: m.id })); }} /> : null}
              {state.me.admin && confirm === `out-${m.id}` ? <Button theme={theme} kind="danger" icon="Trash2" label={tr`Xoá tài khoản này`} onPress={() => { setConfirm(null); void run(() => send({ type: "deleteMember", memberId: m.id })); }} /> : null}
              {confirm === `out-${m.id}` ? <Button theme={theme} kind="danger" label={tr`Mời ${m.name} ra, không vào lại được cho tới khi admin bỏ chặn`} onPress={twice(`out-${m.id}`, () => send({ type: "remove", roomId: room.id, memberId: m.id }))} /> : null}
            </View>
          );
        })}

        {room.bans?.length ? (
          <View style={{ gap: 6 }}>
            <T theme={theme} bold size={14}>{tr`Đã mời ra`}</T>
            {room.bans.map((b) => <View key={b.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><T theme={theme} style={{ flex: 1 }}>{b.name}</T><Button theme={theme} label={tr`Bỏ chặn`} disabled={busy} onPress={() => { void run(() => send({ type: "unban", roomId: room.id, memberId: b.id })); }} /></View>)}
          </View>
        ) : null}
        {room.visibility === "hidden" && room.invites?.length ? (
          <View style={{ gap: 6 }}>
            <T theme={theme} bold size={14}>{tr`Link đã tạo`}</T>
            {room.invites.map((l) => <View key={l.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40 }}><T theme={theme} tone="muted" size={13} style={{ flex: 1 }}>{l.usedAt === null ? tr`Chưa dùng, hết hạn ${shortTime(l.expires)}` : tr`${l.usedBy ?? tr`Người đã rời`} đã dùng`}</T>{l.usedAt === null ? <Button theme={theme} label={tr`Huỷ`} disabled={busy} onPress={() => { void run(() => send({ type: "revokeInvites", roomId: room.id, inviteId: l.id })); }} /> : null}</View>)}
          </View>
        ) : null}
        {room.admin ? (
          <View style={{ gap: 16, marginTop: 6 }}>
            {room.closed ? null : <Toggle theme={theme} label={tr`Người mới chỉ thấy tin từ lúc vào`} hint={tr`Tắt thì người mới đọc được cả tin cũ`} value={room.fromJoin} disabled={busy} onChange={(fromJoin) => { void run(() => send({ type: "fromJoin", roomId: room.id, fromJoin })); }} />}
            {room.closed ? null : <VisibilityPicker theme={theme} value={room.visibility} disabled={busy} onChange={(visibility) => { void run(() => send({ type: "visibility", roomId: room.id, visibility })); }} />}
            <Field theme={theme} label={tr`Tên phòng`} autoCapitalize="sentences" value={name ?? room.name} onChangeText={setName} />
            {name !== null && name.trim() && name.trim() !== room.name ? <Button theme={theme} kind="primary" label={tr`Lưu tên`} disabled={busy} onPress={() => { void run(() => send({ type: "rename", roomId: room.id, name })).then((ok) => { if (ok) setName(null); }); }} /> : null}
            {room.closed
              ? <Button theme={theme} icon="LockOpen" label={tr`Mở lại phòng`} disabled={busy} onPress={() => { void run(() => send({ type: "closed", roomId: room.id, closed: false })); }} />
              : <Button theme={theme} kind="danger" icon="Lock" label={confirm === "close" ? tr`Bấm lần nữa để đóng phòng` : tr`Đóng phòng`} disabled={busy} onPress={twice("close", () => send({ type: "closed", roomId: room.id, closed: true }))} />}
          </View>
        ) : null}
        {<Button theme={theme} kind="danger" icon="LogOut" label={confirm === "leave" ? tr`Bấm lần nữa để rời phòng` : tr`Rời phòng`} disabled={busy} onPress={twice("leave", async () => { await send({ type: "remove", roomId: room.id, memberId: state.me.id }); onLeft(); })} />}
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
