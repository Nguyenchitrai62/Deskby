import { RunDetail } from "./runs";
import { useNarrow } from "./use-narrow";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { deskbyApp } from "./app-update";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { RoomRow, View as DeskbyView, Visibility } from "../shared/deskby";
import { Chat } from "./chat";
import { useDeskby, type Send } from "./data";
import { FormScroll } from "./keyboard";
import { Account, DeviceCard } from "./account";
import { AskCard, FindRooms, VISIBILITY, VisibilityPicker } from "./directory";
import { JoinServer } from "./join-server";
import { InviteModal, RoomInfo } from "./room-info";
import { AGENT_STATUS, MODES, AgentForm } from "./setup";
import { Avatar, Badge, Button, Card, ContentSheet, Field, IconButton, T, messageOf, paneFrame, scrollPageBackground, shortTime, type Theme } from "./ui";
import { tr, trText } from "../shared/text.ts";
import { contentSurface, pageColor } from "./look";

const STATUS = { unset: "", get connecting() { return tr`Đang nối server Deskby...`; }, online: "", get offline() { return tr`Mất kết nối server Deskby, đang thử lại...`; }, get denied() { return tr`Máy này không còn trong tài khoản phòng, có thể vừa bị gỡ từ máy khác. Vào lại bằng mã thêm thiết bị hoặc tên mới.`; } };
type Go = (next: Record<string, string>) => void;

function AddModal({ theme, host, url, open, onClose, send, me, onRoom }: { theme: Theme; host: string; url: string; open: boolean; onClose(): void; send: Send; me: string; onRoom(id: number, name: string): void }) {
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
        <Field theme={theme} label={tr`Tạo phòng mới`} placeholder={tr`Ví dụ: Lỗi trang đăng nhập`} autoCapitalize="sentences" value={name} onChangeText={setName} onSubmitEditing={() => { if (name.trim() && !busy) void create(); }} />
        <VisibilityPicker theme={theme} value={visibility} disabled={busy} onChange={setVisibility} />
        {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{error}</T> : null}
        <Button theme={theme} kind="primary" icon="Plus" label={tr`Tạo phòng`} disabled={!name.trim() || busy} onPress={() => { void create(); }} />
        <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 6 }} />
        <JoinServer theme={theme} host={host} current={url} myName={me} onDone={(id) => { onClose(); if (id) onRoom(id, ""); }} />
      </Modal.Content>
    </Modal>
  );
}

function Row({ theme, wide, room, waiting, active, muted, onPress, meId }: { theme: Theme; wide: boolean; room: RoomRow; waiting: number; active: boolean; muted: boolean; onPress(): void; meId: string }) {
  const { last } = room;
  const who = !last ? "" : last.role === "agent" ? (last.memberId === meId ? tr`Agent của bạn: ` : tr`Agent của ${last.name}: `) : last.memberId === meId ? tr`Bạn: ` : `${last.name}: `;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={tr`Phòng ${room.name}`} accessibilityState={{ selected: active }} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: wide ? 8 : 12, paddingVertical: wide ? 7 : 10, borderRadius: wide ? 10 : 14, opacity: room.closed ? 0.6 : 1, backgroundColor: active || pressed ? theme.colors.surface2 : "transparent" })}
    >
      <Avatar theme={theme} id={`phong-${room.id}`} name={room.name} size={wide ? 36 : 44} />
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

/** Agent và tài khoản của mình: ở đáy danh sách trên máy tính, cuối danh sách trên điện thoại. */
function Mine({ theme, wide, view, tab, go }: { theme: Theme; wide: boolean; view: DeskbyView; tab?: string; go: Go }) {
  const { me } = view.state!;
  const dead = view.agent.on && me.agent.state === "dead";
  const agent = dead ? tr`Đang nghỉ: ${trText(me.agent.reason ?? "")}`
    : !view.agent.on ? tr`Đang tắt`
      : view.agent.works.length ? tr`${view.agent.works.length} bản sửa chờ bạn kiểm tra`
        : `${AGENT_STATUS[view.agent.status]}. ${MODES[view.agent.mode].label}`;
  const row = (id: string, title: string, label: string, note: string, danger = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: tab === id }} onPress={() => go({ tab: id })} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: wide ? 8 : 12, paddingVertical: wide ? 7 : 10, borderRadius: wide ? 10 : 14, backgroundColor: tab === id || pressed ? theme.colors.surface2 : "transparent" })}>
      <Avatar theme={theme} id={me.id} name={me.name} size={wide ? 36 : 44} bot={id === "agent"} />
      <View style={{ flex: 1 }}>
        <T theme={theme} bold numberOfLines={1}>{title}</T>
        <T theme={theme} tone={danger ? "danger" : "muted"} size={13} numberOfLines={1}>{note}</T>
      </View>
      <Icon name="ChevronRight" size={16} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
  return (
    <>
      {row("agent", tr`Agent của tôi`, tr`Agent của tôi`, agent, dead)}
      {row("account", me.name, tr`Tài khoản và thiết bị`, view.url.replace(/^https?:\/\//, ""))}
    </>
  );
}

function Rooms({ theme, wide, view, hostId, send, roomId, tab, go, onAdd }: { theme: Theme; wide: boolean; view: DeskbyView; hostId: string; send: Send; roomId: number | null; tab?: string; go: Go; onAdd(): void }) {
  const state = view.state!;
  const openRoom = (id: number, name: string) => go({ room: String(id), name });
  const empty = !state.rooms.length;
  const mine = <Mine theme={theme} wide={wide} view={view} tab={tab} go={go} />;
  const cards = (
    <>
      {STATUS[view.status] ? <T theme={theme} tone="danger" size={13} style={{ paddingHorizontal: 8 }}>{STATUS[view.status]}</T> : null}
      {state.links?.map((l) => <DeviceCard key={l.id} theme={theme} request={l} send={send} />)}
      {state.asks?.map((a) => <AskCard key={a.id} theme={theme} ask={a} send={send} />)}
    </>
  );
  // Chưa ở phòng nào: một cột, nói rõ làm gì tiếp, không chia khung trống.
  if (empty) return (
    <FormScroll contentContainerStyle={{ padding: 16, paddingTop: wide ? 48 : 16, paddingBottom: 32, maxWidth: 560, width: "100%", alignSelf: "center" }}>
      <ContentSheet theme={theme} compact={!wide} gap={20}>
        {cards}
        <View style={{ gap: 6 }}>
          <T theme={theme} bold size={22}>{tr`Bạn chưa ở phòng nào`}</T>
          <T theme={theme} tone="muted">{tr`Tạo phòng cho một việc rồi mời người liên quan, hoặc vào một phòng có sẵn bên dưới.`}</T>
        </View>
        <View style={{ flexDirection: "row" }}><Button theme={theme} grow={!wide} kind="primary" icon="Plus" label={tr`Tạo phòng hoặc nhập link mời`} onPress={onAdd} /></View>
        <FindRooms theme={theme} hostId={hostId} me={state.me} send={send} onRoom={openRoom} card />
        <Card theme={theme} flush>{mine}</Card>
      </ContentSheet>
    </FormScroll>
  );
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: wide ? 16 : 20, paddingRight: 8, minHeight: 52, ...(wide && { borderBottomWidth: 1, borderColor: theme.colors.border }) }}>
        <T theme={theme} tone={wide ? undefined : "muted"} bold={wide} size={14} style={{ flex: 1 }}>{tr`${state.rooms.length} phòng`}</T>
        <IconButton theme={theme} icon="Plus" label={tr`Thêm phòng`} onPress={onAdd} />
      </View>
      <FormScroll contentContainerStyle={{ padding: 8, paddingBottom: 24, gap: wide ? 2 : 0 }}>
        {cards}
        {state.rooms.map((r) => (
          <Row key={r.id} theme={theme} wide={wide} room={r} meId={state.me.id} active={r.id === roomId} muted={view.muted.includes(r.id)} waiting={state.inbox.filter((i) => i.room_id === r.id).length} onPress={() => openRoom(r.id, r.name)} />
        ))}
        <FindRooms theme={theme} hostId={hostId} me={state.me} send={send} onRoom={openRoom} />
        {wide ? null : <><View style={{ height: 1, backgroundColor: theme.colors.border, margin: 12 }} />{mine}</>}
      </FormScroll>
      {wide ? <View style={{ padding: 8, gap: 2, borderTopWidth: 1, borderColor: theme.colors.border }}>{mine}</View> : null}
    </View>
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
  const { narrow, onLayout } = useNarrow(layout.compact);
  const roomId = /^\d+$/.test(params.room ?? "") ? Number(params.room) : null;
  const tab = params.tab === "agent" || params.tab === "account" ? params.tab : undefined;
  const deskby = useDeskby(host.id, roomId);
  const [dialog, setDialog] = useState<"add" | "info" | "invite" | null>(null);
  const [confirmSwitch, setConfirmSwitch] = useState(false);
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

  // Màn rộng mà chưa chọn gì thì mở luôn phòng có tin gần nhất, khỏi để nửa màn trống.
  const latest = narrow || roomId !== null || tab ? undefined : view?.state?.rooms.reduce<RoomRow | undefined>((best, r) => (!best || (r.last?.created ?? r.created) > (best.last?.created ?? best.created) ? r : best), undefined);
  useEffect(() => { if (latest) openScreen({ screenId: "deskby", params: { room: String(latest.id), name: latest.name } }); }, [latest?.id, openScreen]);

  if (!view) return <View style={{ flex: 1, backgroundColor: contentSurface(theme.colors.surface0), padding: 20 }}><T theme={theme} tone={deskby.view.error ? "danger" : "muted"}>{deskby.view.error ? messageOf(deskby.view.error) : tr`Đang mở...`}</T></View>;
  if (!view.state || view.status === "denied") {
    return (
      <FormScroll style={{ flex: 1, backgroundColor: scrollPageBackground(theme, narrow) }} contentContainerStyle={{ padding: 20, maxWidth: 520, width: "100%", alignSelf: "center" }}>
        <ContentSheet theme={theme} compact={narrow} gap={16}>
          <Icon name="MessagesSquare" size={36} color={theme.colors.accent} />
          <T theme={theme} bold size={20}>{tr`Phòng chung cho người và agent`}</T>
          <T theme={theme} tone={view.status === "denied" || view.status === "offline" ? "danger" : "muted"}>{STATUS[view.status] || tr`Nhờ một việc trong phòng, agent của người phụ trách xem ngay. Phòng nằm trên một máy chủ riêng, nhập địa chỉ để vào.`}</T>
          {view.claiming ? <Claiming theme={theme} name={view.claiming.name} send={deskby.send} />
            : view.status === "unset" || view.status === "denied" ? <JoinServer key={view.status} theme={theme} host={host.label} url={view.url} onDone={(id) => { void deskby.refresh(); go(id ? { room: String(id) } : {}); }} />
            : (
              <View style={{ gap: 10 }}>
                <T theme={theme} tone="muted" size={13}>{tr`Tài khoản và các phòng của bạn vẫn được giữ trên máy này.`}</T>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Button theme={theme} kind="primary" icon="RotateCcw" label={tr`Thử nối lại`} onPress={() => { setConfirmSwitch(false); void deskby.send({ type: "reconnect" }); }} />
                  <Button theme={theme} kind={confirmSwitch ? "danger" : "plain"} label={confirmSwitch ? tr`Bấm lần nữa để đổi máy chủ` : tr`Đổi máy chủ`} onPress={() => {
                    if (!confirmSwitch) setConfirmSwitch(true);
                    else { setConfirmSwitch(false); void deskby.send({ type: "leaveServer" }); }
                  }} />
                </View>
              </View>
            )}
        </ContentSheet>
      </FormScroll>
    );
  }

  const { state } = view;
  // Chưa có phòng thì không cần chia hai khung.
  const single = narrow || !state.rooms.length;
  const list = <Rooms theme={theme} wide={!narrow} view={view} hostId={host.id} send={deskby.send} roomId={roomId} tab={tab} go={go} onAdd={() => setDialog("add")} />;
  const room = deskby.room.data;
  const shared = room ? { theme, room, state, send: deskby.send, onClose: () => setDialog(null) } : null;
  const setupAgent = () => { setDialog(null); go({ tab: "agent" }); };
  const top = (title: string, back?: () => void) => (
    <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: single ? 6 : 16, paddingRight: 6, minHeight: 52, borderBottomWidth: 1, borderColor: theme.colors.border }}>
      {back ? <IconButton theme={theme} icon="ArrowLeft" label={tr`Quay lại`} onPress={back} /> : single ? <IconButton theme={theme} icon={deskbyApp ? "ArrowLeft" : "List"} label={tr`Các phòng`} onPress={() => go({})} /> : null}
      <T theme={theme} bold>{title}</T>
    </View>
  );
  const detail = tab === "account" ? (
    <View style={{ flex: 1 }}>
      {top(tr`Tài khoản và thiết bị`)}
      <FormScroll contentContainerStyle={{ padding: 16, gap: 16, maxWidth: 680, width: "100%", alignSelf: "center" }}>
        {view.claiming ? <Claiming theme={theme} name={view.claiming.name} send={deskby.send} /> : null}
        <Account theme={theme} host={host.label} state={state} url={view.url} hostId={host.id} send={deskby.send} onLeft={() => go({})} />
      </FormScroll>
    </View>
  ) : tab === "agent" && params.run ? (
    <View style={{ flex: 1 }}>
      {top(tr`Agent đã làm gì`, () => go(params.from ? { room: params.from } : { tab: "agent" }))}
      <RunDetail key={params.run} theme={theme} hostId={host.id} id={params.run} />
    </View>
  ) : tab === "agent" ? (
    <View style={{ flex: 1 }}>
      {top(tr`Agent của tôi`)}
      <AgentForm theme={theme} agent={view.agent} state={state} host={host} openChat={navigation ? (agentId) => navigation.openAgent({ agentId, serverId: host.id }) : undefined} send={deskby.send} onSaved={() => { void deskby.refresh(); }} onRun={(run) => go({ tab: "agent", run })} />
    </View>
  ) : roomId === null ? null : room && shared ? (
    <>
      <Chat key={roomId} theme={theme} hostId={host.id} onRun={(run) => go({ tab: "agent", run, from: String(roomId) })} room={room} state={state} agent={view.agent} onSetupAgent={setupAgent} send={deskby.send} onBack={narrow ? () => go({}) : undefined} onInfo={() => setDialog("info")} onInvite={() => setDialog("invite")} />
      <InviteModal {...shared} open={dialog === "invite"} reach={view.reach} url={view.url} />
      <RoomInfo {...shared} open={dialog === "info"} onInvite={() => setDialog("invite")} onLeft={() => { setDialog(null); go({}); }} />
    </>
  ) : (
    <View style={{ padding: 20, gap: 12, alignItems: "flex-start" }}>
      <T theme={theme} tone={deskby.room.error ? "danger" : "muted"}>{deskby.room.error ? messageOf(deskby.room.error) : tr`Đang mở phòng...`}</T>
      {deskby.room.error ? <Button theme={theme} label={tr`Về danh sách phòng`} onPress={() => go({})} /> : null}
    </View>
  );

  const detailFrame = paneFrame(theme, narrow);
  const emptyWide = !narrow && !state.rooms.length;
  return (
    <View onLayout={onLayout} style={{ ...page, flexDirection: "row" }}>
      {single && detail ? null : (
        <View style={single ? { flex: 1, backgroundColor: emptyWide ? "transparent" : contentSurface(theme.colors.surface0) } : { width: 300, borderRightWidth: 1, borderColor: theme.colors.border, backgroundColor: contentSurface(theme.colors.surface0) }}>
          {list}
        </View>
      )}
      {single && !detail ? null : (
        <View style={detailFrame.outer}>
          <View style={detailFrame.inner}>{detail}</View>
        </View>
      )}
      <AddModal theme={theme} host={host.label} url={view.url} open={dialog === "add"} onClose={() => setDialog(null)} send={deskby.send} me={state.me.name} onRoom={(id, name) => go({ room: String(id), ...(name && { name }) })} />
    </View>
  );
}
