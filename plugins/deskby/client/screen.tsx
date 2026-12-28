import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { deskbyApp } from "./app-update";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { RoomRow, View as DeskbyView, Visibility } from "../shared/deskby";
import { Chat } from "./chat";
import { useDeskby, type Send } from "./data";
import { Account, DeviceCard } from "./account";
import { AskCard, FindRooms, VISIBILITY, VisibilityPicker } from "./directory";
import { JoinServer } from "./join-server";
import { InviteModal, RoomInfo } from "./room-info";
import { AGENT_STATUS, MODES, AgentForm } from "./setup";
import { Avatar, Badge, Button, Card, Field, IconButton, T, messageOf, shortTime, type Theme } from "./ui";
import { tr, trText } from "../shared/text.ts";
import { pageColor } from "./look";

const STATUS = { unset: "", get connecting() { return tr`Đang nối server Deskby...`; }, online: "", get offline() { return tr`Mất kết nối server Deskby, đang thử lại...`; }, get denied() { return tr`Máy này không còn trong tài khoản phòng, có thể vừa bị gỡ từ máy khác. Vào lại bằng mã thêm thiết bị hoặc tên mới.`; } };
type Go = (next: Record<string, string>) => void;

function AddModal({ theme, open, onClose, send, me, onRoom }: { theme: Theme; open: boolean; onClose(): void; send: Send; me: string; onRoom(id: number, name: string): void }) {
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("ask");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const { id } = await send({ type: "createRoom", name, visibility });
      onRoom(id!, name.trim());
      setName(""); setError(""); onClose();
    } catch (e) { setError(messageOf(e)); }
    setBusy(false);
  };
  return (
    <Modal title={tr`Thêm phòng`} open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Modal.Content>
        <Field theme={theme} label={tr`Tạo phòng mới`} placeholder={tr`Ví dụ: Lỗi trang đăng nhập`} autoCapitalize="sentences" value={name} onChangeText={setName} />
        <VisibilityPicker theme={theme} value={visibility} disabled={busy} onChange={setVisibility} />
        {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
        <Button theme={theme} kind="primary" icon="Plus" label={tr`Tạo phòng`} disabled={!name.trim() || busy} onPress={() => { void create(); }} />
        <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 6 }} />
        <T theme={theme} bold size={14}>{tr`Có link mời, hoặc mã của máy khác`}</T>
        <JoinServer theme={theme} myName={me} onDone={(id) => { onClose(); if (id) onRoom(id, ""); }} />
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
          {room.agentJoined ? <Icon name="Bot" size={14} color={theme.colors.statusSuccess} /> : null}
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

function Rooms({ theme, view, hostId, send, roomId, tab, go, onAdd }: { theme: Theme; view: DeskbyView; hostId: string; send: Send; roomId: number | null; tab?: string; go: Go; onAdd(): void }) {
  const onAgent = tab === "agent";
  const state = view.state!;
  const dead = view.agent.on && state.me.agent.state === "dead";
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 8, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 12, minHeight: 48 }}>
        {/* App Deskby đã ghi "Phòng" ở đầu màn. */}
        {deskbyApp ? <T theme={theme} tone="muted" size={13} style={{ flex: 1 }}>{tr`${state.rooms.length} phòng`}</T> : <T theme={theme} bold size={17} style={{ flex: 1 }}>{tr`Phòng`}</T>}
        <IconButton theme={theme} icon="Plus" label={tr`Thêm phòng`} onPress={onAdd} />
      </View>
      {STATUS[view.status] ? <T theme={theme} tone="danger" size={13} style={{ paddingHorizontal: 12, paddingBottom: 8 }}>{STATUS[view.status]}</T> : null}
      {state.links?.length ? <View style={{ gap: 8, paddingHorizontal: 6, paddingBottom: 8 }}>{state.links.map((l) => <DeviceCard key={l.id} theme={theme} request={l} send={send} />)}</View> : null}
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
      <FindRooms theme={theme} hostId={hostId} me={state.me} send={send} onRoom={(id, name) => go({ room: String(id), name })} />
      <View style={{ height: 1, backgroundColor: theme.colors.border, margin: 12 }} />
      <Pressable accessibilityRole="button" accessibilityLabel={tr`Agent của tôi`} onPress={() => go({ tab: "agent" })} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: onAgent || pressed ? theme.colors.surface2 : "transparent" })}>
        <Avatar theme={theme} id={state.me.id} name={state.me.name} size={44} bot />
        <View style={{ flex: 1 }}>
          <T theme={theme} bold>{tr`Agent của tôi`}</T>
          <T theme={theme} tone={dead ? "danger" : "muted"} size={13} numberOfLines={1}>{dead ? tr`Đang nghỉ: ${trText(state.me.agent.reason ?? "")}` : view.agent.on ? view.agent.works.length ? tr`${view.agent.works.length} bản sửa chờ bạn kiểm tra` : `${AGENT_STATUS[view.agent.status]}, ${MODES[view.agent.mode].short}` : tr`Đang tắt`}</T>
        </View>
        <Icon name="ChevronRight" size={18} color={theme.colors.foregroundMuted} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={tr`Tài khoản và thiết bị`} onPress={() => go({ tab: "account" })} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: tab === "account" || pressed ? theme.colors.surface2 : "transparent" })}>
        <Avatar theme={theme} id={state.me.id} name={state.me.name} size={44} />
        <View style={{ flex: 1 }}>
          <T theme={theme} bold numberOfLines={1}>{state.me.name}</T>
          <T theme={theme} tone="muted" size={13} numberOfLines={1}>{tr`Tài khoản và thiết bị, ${view.url.replace(/^https?:\/\//, "")}`}</T>
        </View>
        <Icon name="ChevronRight" size={18} color={theme.colors.foregroundMuted} />
      </Pressable>
    </ScrollView>
  );
}

/** Máy này đã nhập mã, đang chờ máy kia bấm đồng ý. Đóng app cũng được. */
function Claiming({ theme, name, send }: { theme: Theme; name: string; send: Send }) {
  return (
    <Card theme={theme} accent>
      <T theme={theme} bold>{tr`Bấm đồng ý ở máy kia`}</T>
      <T theme={theme} tone="muted" size={13}>{tr`Mở mục Phòng ở máy đang dùng tên "${name}" rồi bấm Đồng ý. Máy này tự vào.`}</T>
      <View style={{ flexDirection: "row" }}><Button theme={theme} label={tr`Thôi`} onPress={() => { void send({ type: "cancelClaim" }); }} /></View>
    </Card>
  );
}

export function DeskbyScreen({ theme, host, layout, params, openScreen, navigation }: PluginScreenProps) {
  const roomId = /^\d+$/.test(params.room ?? "") ? Number(params.room) : null;
  const tab = params.tab === "agent" || params.tab === "account" ? params.tab : undefined;
  const deskby = useDeskby(host.id, roomId);
  const [dialog, setDialog] = useState<"add" | "info" | "invite" | null>(null);
  const go: Go = (next) => openScreen({ screenId: "deskby", params: next });
  const view = deskby.view.data;
  const page = { flex: 1, backgroundColor: pageColor(theme.colors.surface0) } as const;

  // Phòng đang mở vừa bị xoá hoặc mình không còn trong phòng thì quay ra danh sách. Phòng vừa tạo chưa kịp có trong danh sách thì chờ.
  const listed = useRef<number | null>(null);
  const roomFailed = !!deskby.room.error;
  useEffect(() => {
    if (roomId === null || !view?.state) return;
    if (view.state.rooms.some((r) => r.id === roomId)) { listed.current = roomId; return; }
    if (listed.current !== roomId && !roomFailed) return;
    setDialog(null);
    openScreen({ screenId: "deskby", params: {} });
  }, [roomId, view?.state, roomFailed, openScreen]);

  if (!view) return <View style={{ ...page, padding: 20 }}><T theme={theme} tone={deskby.view.error ? "danger" : "muted"}>{deskby.view.error ? messageOf(deskby.view.error) : tr`Đang mở...`}</T></View>;
  if (!view.state || view.status === "denied") {
    return (
      <ScrollView style={page} contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 520, width: "100%", alignSelf: "center" }} keyboardShouldPersistTaps="handled">
        <Icon name="MessagesSquare" size={36} color={theme.colors.accent} />
        <T theme={theme} bold size={20}>{tr`Phòng chung cho người và agent`}</T>
        <T theme={theme} tone={view.status === "denied" || view.status === "offline" ? "danger" : "muted"}>{STATUS[view.status] || tr`Nhờ một việc trong phòng, agent của người phụ trách xem ngay. Phòng nằm trên một máy chủ riêng, nhập địa chỉ để vào.`}</T>
        {view.claiming ? <Claiming theme={theme} name={view.claiming.name} send={deskby.send} />
          : view.status === "unset" || view.status === "denied" ? <JoinServer key={view.status} theme={theme} url={view.url} onDone={(id) => { void deskby.refresh(); go(id ? { room: String(id) } : {}); }} />
          : <Button theme={theme} label={tr`Đổi máy chủ`} onPress={() => { void deskby.send({ type: "leaveServer" }); }} />}
      </ScrollView>
    );
  }

  const { state } = view;
  const list = <Rooms theme={theme} view={view} hostId={host.id} send={deskby.send} roomId={roomId} tab={tab} go={go} onAdd={() => setDialog("add")} />;
  const room = deskby.room.data;
  const shared = room ? { theme, room, state, send: deskby.send, onClose: () => setDialog(null) } : null;
  const setupAgent = () => { setDialog(null); go({ tab: "agent" }); };
  const top = (title: string) => (layout.compact ? <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, minHeight: 52, borderBottomWidth: 1, borderColor: theme.colors.border }}><IconButton theme={theme} icon={deskbyApp ? "ArrowLeft" : "List"} label={tr`Các phòng`} onPress={() => go({})} /><T theme={theme} bold>{title}</T></View> : null);
  const detail = tab === "account" ? (
    <View style={{ flex: 1 }}>
      {top(tr`Tài khoản và thiết bị`)}
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, maxWidth: 680, width: "100%", alignSelf: "center" }} keyboardShouldPersistTaps="handled">
        {view.claiming ? <Claiming theme={theme} name={view.claiming.name} send={deskby.send} /> : null}
        <Account theme={theme} state={state} url={view.url} hostId={host.id} send={deskby.send} onLeft={() => go({})} />
      </ScrollView>
    </View>
  ) : tab === "agent" ? (
    <View style={{ flex: 1 }}>
      {top(tr`Agent của tôi`)}
      <AgentForm theme={theme} agent={view.agent} state={state} host={host} openChat={navigation ? (agentId) => navigation.openAgent({ agentId, serverId: host.id }) : undefined} send={deskby.send} onSaved={() => { void deskby.refresh(); }} />
    </View>
  ) : roomId === null ? null : room && shared ? (
    <>
      <Chat key={roomId} theme={theme} room={room} state={state} agent={view.agent} onSetupAgent={setupAgent} send={deskby.send} onBack={layout.compact ? () => go({}) : undefined} onInfo={() => setDialog("info")} onInvite={() => setDialog("invite")} />
      <InviteModal {...shared} open={dialog === "invite"} reach={view.reach} url={view.url} />
      <RoomInfo {...shared} open={dialog === "info"} onInvite={() => setDialog("invite")} onLeft={() => { setDialog(null); go({}); }} />
    </>
  ) : (
    <View style={{ padding: 20, gap: 12, alignItems: "flex-start" }}>
      <T theme={theme} tone={deskby.room.error ? "danger" : "muted"}>{deskby.room.error ? messageOf(deskby.room.error) : tr`Đang mở phòng...`}</T>
      {deskby.room.error ? <Button theme={theme} label={tr`Về danh sách phòng`} onPress={() => go({})} /> : null}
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
      <AddModal theme={theme} open={dialog === "add"} onClose={() => setDialog(null)} send={deskby.send} me={state.me.name} onRoom={(id, name) => go({ room: String(id), ...(name && { name }) })} />
    </View>
  );
}
