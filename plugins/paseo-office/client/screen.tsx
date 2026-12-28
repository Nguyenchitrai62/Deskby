import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { officeApp } from "./app-update";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { RoomRow, View as OfficeView, Visibility } from "../shared/office";
import { Chat } from "./chat";
import { useOffice, type Send } from "./data";
import { AskCard, FindRooms, VISIBILITY, VisibilityPicker } from "./directory";
import { InviteModal, RoomInfo } from "./room-info";
import { AGENT_STATUS, MODES, AgentForm, ConnectForm } from "./setup";
import { Avatar, Badge, Button, Field, IconButton, T, Toggle, messageOf, shortTime, type Theme } from "./ui";
import { tr, trText } from "../shared/text.ts";
import { pageColor } from "./look";

const STATUS = { unset: "", get connecting() { return tr`Đang nối server Deskby...`; }, online: "", get offline() { return tr`Mất kết nối server Deskby, đang thử lại...`; }, get denied() { return tr`Server Deskby không nhận phiên này nữa. Dán lại link riêng của bạn để vào.`; } };
type Go = (next: Record<string, string>) => void;

function AddModal({ theme, open, onClose, send, agentOn, onRoom }: { theme: Theme; open: boolean; onClose(): void; send: Send; agentOn: boolean; onRoom(id: number, name: string): void }) {
  const [name, setName] = useState("");
  const [withAgent, setWithAgent] = useState(true);
  const [visibility, setVisibility] = useState<Visibility>("lan");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const { id } = await send({ type: "createRoom", name, visibility });
      if (agentOn && withAgent) await send({ type: "agentJoined", roomId: id!, joined: true });
      onRoom(id!, name.trim());
      setName(""); setError(""); onClose();
    } catch (e) { setError(messageOf(e)); }
    setBusy(false);
  };
  return (
    <Modal title={tr`Thêm phòng`} open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Modal.Content>
        <Field theme={theme} label={tr`Tạo phòng mới`} placeholder={tr`Ví dụ: Lỗi trang đăng nhập`} autoCapitalize="sentences" value={name} onChangeText={setName} />
        {agentOn ? <Toggle theme={theme} label={tr`Cho agent của tôi vào luôn`} value={withAgent} onChange={setWithAgent} /> : null}
        <VisibilityPicker theme={theme} value={visibility} disabled={busy} onChange={setVisibility} />
        {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
        <Button theme={theme} kind="primary" icon="Plus" label={tr`Tạo phòng`} disabled={!name.trim() || busy} onPress={() => { void create(); }} />
        <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 6 }} />
        <ConnectForm theme={theme} first={false} onDone={(id) => { onClose(); if (id) onRoom(id, ""); }} />
      </Modal.Content>
    </Modal>
  );
}

function Row({ theme, room, waiting, active, muted, onPress, meId }: { theme: Theme; room: RoomRow; waiting: number; active: boolean; muted: boolean; onPress(): void; meId: string }) {
  const { last } = room;
  const who = !last ? "" : last.role === "agent" ? (last.memberId === meId ? tr`Agent của bạn: ` : tr`Agent của ${last.name}: `) : last.memberId === meId ? tr`Bạn: ` : `${last.name}: `;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={tr`Phòng ${room.name}`} accessibilityState={{ selected: active }} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, opacity: room.closed ? 0.6 : 1, backgroundColor: active || pressed ? theme.colors.surface2 : "transparent" })}
    >
      <Avatar theme={theme} id={`phong-${room.id}`} name={room.name} size={44} />
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <T theme={theme} bold numberOfLines={1} style={{ flexShrink: 1 }}>{room.name}</T>
          {muted ? <Icon name="BellOff" size={13} color={theme.colors.foregroundMuted} /> : null}
          <View style={{ flex: 1 }} />
          <T theme={theme} tone="muted" size={12}>{shortTime(last?.created ?? room.created)}</T>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <T theme={theme} tone={waiting || room.unread ? undefined : "muted"} bold={waiting > 0} size={13} numberOfLines={1} style={{ flex: 1, ...(waiting > 0 && { color: theme.colors.statusWarning }) }}>
            {waiting ? tr`${waiting} việc chờ bạn trả lời` : room.closed ? tr`Đã đóng` : last ? `${who}${last.text.replace(/^>.*\n?/gm, "").replace(/[*_`#]/g, "").trim() || tr`[Ảnh]`}` : tr`Chưa có tin`}
          </T>
          <Badge theme={theme} count={room.unread} />
        </View>
      </View>
    </Pressable>
  );
}

function Rooms({ theme, view, hostId, send, roomId, onAgent, go, onAdd }: { theme: Theme; view: OfficeView; hostId: string; send: Send; roomId: number | null; onAgent: boolean; go: Go; onAdd(): void }) {
  const state = view.state!;
  const dead = view.agent.on && state.me.agent.state === "dead";
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 8, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 12, minHeight: 48 }}>
        {/* App Office đã ghi "Phòng" ở đầu màn. */}
        {officeApp ? <T theme={theme} tone="muted" size={13} style={{ flex: 1 }}>{state.rooms.length}{tr` phòng`}</T> : <T theme={theme} bold size={17} style={{ flex: 1 }}>{tr`Phòng`}</T>}
        <IconButton theme={theme} icon="Plus" label={tr`Thêm phòng`} onPress={onAdd} />
      </View>
      {STATUS[view.status] ? <T theme={theme} tone="danger" size={13} style={{ paddingHorizontal: 12, paddingBottom: 8 }}>{STATUS[view.status]}</T> : null}
      {state.asks?.length ? <View style={{ gap: 8, paddingHorizontal: 6, paddingBottom: 8 }}>{state.asks.map((a) => <AskCard key={a.id} theme={theme} ask={a} send={send} />)}</View> : null}
      {state.rooms.length ? null : (
        <View style={{ padding: 16, gap: 12 }}>
          <T theme={theme} tone="muted">{tr`Bạn chưa ở phòng nào. Tạo phòng cho một việc, rồi mời người liên quan vào.`}</T>
          <Button theme={theme} kind="primary" icon="Plus" label={tr`Thêm phòng`} onPress={onAdd} />
        </View>
      )}
      {state.rooms.map((r) => (
        <Row key={r.id} theme={theme} room={r} meId={state.me.id} active={r.id === roomId} muted={view.muted.includes(r.id)} waiting={state.inbox.filter((i) => i.room_id === r.id).length} onPress={() => go({ room: String(r.id), name: r.name })} />
      ))}
      <FindRooms theme={theme} hostId={hostId} first={false} waiting={null} send={send} />
      <View style={{ height: 1, backgroundColor: theme.colors.border, margin: 12 }} />
      <Pressable accessibilityRole="button" accessibilityLabel={tr`Agent của tôi`} onPress={() => go({ tab: "agent" })} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: onAgent || pressed ? theme.colors.surface2 : "transparent" })}>
        <Avatar theme={theme} id={state.me.id} name={state.me.name} size={44} bot />
        <View style={{ flex: 1 }}>
          <T theme={theme} bold>{tr`Agent của tôi`}</T>
          <T theme={theme} tone={dead ? "danger" : "muted"} size={13} numberOfLines={1}>{dead ? tr`Đang nghỉ: ${trText(state.me.agent.reason ?? "")}` : view.agent.on ? view.agent.works.length ? tr`${view.agent.works.length} bản sửa chờ bạn kiểm tra` : `${AGENT_STATUS[view.agent.status]}, ${MODES[view.agent.mode].short}` : tr`Đang tắt`}</T>
        </View>
        <Icon name="ChevronRight" size={18} color={theme.colors.foregroundMuted} />
      </Pressable>
    </ScrollView>
  );
}

export function OfficeScreen({ theme, host, layout, params, openScreen, navigation }: PluginScreenProps) {
  const roomId = /^\d+$/.test(params.room ?? "") ? Number(params.room) : null;
  const onAgent = params.tab === "agent";
  const office = useOffice(host.id, roomId);
  const [dialog, setDialog] = useState<"add" | "info" | "invite" | null>(null);
  const go: Go = (next) => openScreen({ screenId: "office", params: next });
  const view = office.view.data;
  const page = { flex: 1, backgroundColor: pageColor(theme.colors.surface0) } as const;

  // Nếu phòng đang mở vừa bị xoá hoặc mình không còn trong phòng, tự quay ra danh sách phòng ngay.
  useEffect(() => {
    if (roomId !== null && view?.state && !view.state.rooms.some((r) => r.id === roomId)) {
      setDialog(null);
      openScreen({ screenId: "office", params: {} });
    }
  }, [roomId, view?.state, openScreen]);

  if (!view) return <View style={{ ...page, padding: 20 }}><T theme={theme} tone={office.view.error ? "danger" : "muted"}>{office.view.error ? messageOf(office.view.error) : tr`Đang mở...`}</T></View>;
  if (!view.state || view.status === "denied") {
    const canJoin = view.status === "unset" || view.status === "denied";
    return (
      <ScrollView style={page} contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 520, width: "100%", alignSelf: "center" }} keyboardShouldPersistTaps="handled">
        <Icon name="MessagesSquare" size={36} color={theme.colors.accent} />
        <T theme={theme} bold size={20}>{tr`Phòng chung cho người và agent`}</T>
        <T theme={theme} tone={view.status === "denied" || view.status === "offline" ? "danger" : "muted"}>{STATUS[view.status] || tr`Nhờ một việc trong phòng, agent của người phụ trách xem ngay. Dán link đồng nghiệp gửi để vào.`}</T>
        {view.status === "unset" ? <FindRooms theme={theme} hostId={host.id} first waiting={view.waiting} send={office.send} /> : null}
        {canJoin && !view.waiting ? <ConnectForm theme={theme} first={view.status === "unset"} onDone={(id) => { void office.refresh(); go(id ? { room: String(id) } : {}); }} /> : null}
      </ScrollView>
    );
  }

  const { state } = view;
  const list = <Rooms theme={theme} view={view} hostId={host.id} send={office.send} roomId={roomId} onAgent={onAgent} go={go} onAdd={() => setDialog("add")} />;
  const room = office.room.data;
  const shared = room ? { theme, room, state, send: office.send, onClose: () => setDialog(null) } : null;
  const detail = onAgent ? (
    <View style={{ flex: 1 }}>
      {layout.compact ? <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, minHeight: 52, borderBottomWidth: 1, borderColor: theme.colors.border }}><IconButton theme={theme} icon={officeApp ? "ArrowLeft" : "List"} label={tr`Các phòng`} onPress={() => go({})} /><T theme={theme} bold>{tr`Agent của tôi`}</T></View> : null}
      <AgentForm theme={theme} agent={view.agent} state={state} host={host} openChat={navigation ? (agentId) => navigation.openAgent({ agentId, serverId: host.id }) : undefined} send={office.send} onSaved={() => { void office.refresh(); }} />
    </View>
  ) : roomId === null ? null : room && shared ? (
    <>
      <Chat key={roomId} theme={theme} room={room} state={state} send={office.send} onBack={layout.compact ? () => go({}) : undefined} onInfo={() => setDialog("info")} onInvite={() => setDialog("invite")} />
      <InviteModal {...shared} open={dialog === "invite"} reach={view.reach} />
      <RoomInfo {...shared} open={dialog === "info"} muted={view.muted.includes(roomId)} agentOn={view.agent.on} onInvite={() => setDialog("invite")} onSetupAgent={() => { setDialog(null); go({ tab: "agent" }); }} onLeft={() => { setDialog(null); go({}); }} />
    </>
  ) : (
    <View style={{ padding: 20, gap: 12, alignItems: "flex-start" }}>
      <T theme={theme} tone={office.room.error ? "danger" : "muted"}>{office.room.error ? messageOf(office.room.error) : tr`Đang mở phòng...`}</T>
      {office.room.error ? <Button theme={theme} label={tr`Về danh sách phòng`} onPress={() => go({})} /> : null}
    </View>
  );

  return (
    <View style={{ ...page, flexDirection: "row" }}>
      {layout.compact && detail ? null : <View style={layout.compact ? { flex: 1 } : { width: 320, borderRightWidth: 1, borderColor: theme.colors.border }}>{list}</View>}
      {layout.compact && !detail ? null : (
        <View style={{ flex: 1 }}>
          {detail ?? <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 10 }}><Icon name="MessagesSquare" size={36} color={theme.colors.foregroundMuted} /><T theme={theme} tone="muted">{tr`Chọn một phòng để xem tin`}</T></View>}
        </View>
      )}
      <AddModal theme={theme} open={dialog === "add"} onClose={() => setDialog(null)} send={office.send} agentOn={view.agent.on} onRoom={(id, name) => go({ room: String(id), ...(name && { name }) })} />
    </View>
  );
}
