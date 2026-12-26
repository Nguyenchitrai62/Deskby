import { Icon, Markdown, Modal, ScrollView, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { officeApp } from "./app-update";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform, Pressable, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView as NativeScrollView } from "react-native";
import type { InboxItem, Message, OfficeState, Room } from "../shared/office";
import type { Send } from "./data";
import { useKeyboardSpace } from "./keyboard";
import { Avatar, Button, Card, FONT, IconButton, T, Toggle, clock, dayKey, dayName, messageOf, type Theme } from "./ui";
import { tr, trText } from "../shared/text.ts";
import { pageColor } from "./look";

const RUNNING = ["web", "queued", "running"];
const GROUP_MS = 5 * 60000;
const drafts = new Map<string, string>(); // Đổi phòng rồi quay lại vẫn còn chữ đang gõ dở.
type Pending = { key: number; text: string; failed: string | null };

/** Tách phần trích dẫn ở đầu tin: các dòng bắt đầu bằng ">". */
function splitQuote(text: string): { quote: string; body: string } {
  const lines = text.split("\n");
  let n = 0;
  while (n < lines.length && lines[n].startsWith(">")) n++;
  return { quote: lines.slice(0, n).map((l) => l.replace(/^>\s?/, "")).join("\n"), body: lines.slice(n).join("\n").trim() };
}

function Body({ theme, text, color, agent }: { theme: Theme; text: string; color: string; agent: boolean }) {
  if (agent) return <Markdown>{text}</Markdown>;
  const { quote, body } = splitQuote(text);
  return (
    <View style={{ gap: 6 }}>
      {quote ? <View style={{ borderLeftWidth: 3, borderColor: color, paddingLeft: 8, opacity: 0.75 }}><T theme={theme} size={13} numberOfLines={3} style={{ color }}>{quote}</T></View> : null}
      <T theme={theme} selectable={Platform.OS === "web"} style={{ color }}>
        {body.split(/(@agent-[a-z0-9_]+)/gi).map((part, i) => (i % 2 ? <T key={i} theme={theme} bold style={{ color }}>{part}</T> : part))}
      </T>
    </View>
  );
}

/** Tin của mình bên phải, màu nhấn. Agent của mình cũng bên phải vì nói thay mình, nhưng có viền và hình robot. Người khác bên trái. */
function Bubble({ theme, message, mine, first, onHold }: { theme: Theme; message: Message; mine: boolean; first: boolean; onHold(): void }) {
  const agent = message.role === "agent";
  const solid = mine && !agent;
  const name = message.name ?? "";
  return (
    <View style={{ flexDirection: mine ? "row-reverse" : "row", gap: 8, marginTop: first ? 12 : 3 }}>
      {mine && !agent ? null : <View style={{ width: 32 }}>{first ? <Avatar theme={theme} id={message.member_id ?? ""} name={name} size={32} bot={agent} /> : null}</View>}
      <View style={{ maxWidth: "82%", flexShrink: 1, alignItems: mine ? "flex-end" : "flex-start", gap: 3 }}>
        {first ? <T theme={theme} tone="muted" size={12}>{agent ? (mine ? tr`Agent của bạn` : tr`Agent của ${name}`) : mine ? "" : name}{mine && !agent ? "" : "  "}{clock(message.created)}</T> : null}
        <Pressable
          accessibilityHint={tr`Giữ để chép hoặc trả lời`} onLongPress={onHold} delayLongPress={300}
          style={{
            borderRadius: 18, paddingHorizontal: 14, paddingVertical: agent ? 4 : 9, maxWidth: "100%",
            ...(first && (mine ? { borderTopRightRadius: 6 } : { borderTopLeftRadius: 6 })),
            backgroundColor: solid ? theme.colors.accent : agent ? theme.colors.surface1 : theme.colors.surface2,
            borderWidth: agent ? 1 : 0, borderColor: mine ? theme.colors.accent : theme.colors.border,
          }}
        >
          <Body theme={theme} text={message.text} agent={agent} color={solid ? theme.colors.accentForeground : theme.colors.foreground} />
        </Pressable>
      </View>
    </View>
  );
}

function Divider({ theme, label, accent }: { theme: Theme; label: string; accent?: boolean }) {
  const line = { flex: 1, height: 1, backgroundColor: accent ? theme.colors.accent : theme.colors.border } as const;
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 16, marginBottom: 4 }}><View style={line} /><T theme={theme} tone={accent ? "accent" : "muted"} size={12}>{label}</T><View style={line} /></View>;
}

/** Việc agent không tự quyết. Gọn lại: đọc câu agent soạn, bấm gửi; muốn khác thì mở ra sửa. */
export function Decision({ theme, item, send }: { theme: Theme; item: InboxItem; send: Send }) {
  const [text, setText] = useState(item.plan ? "" : (item.suggestion ?? ""));
  const [editing, setEditing] = useState(!item.suggestion && item.status !== "dead");
  const [remember, setRemember] = useState(false);
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  const decide = (action: "approve" | "reply" | "retry" | "dismiss" | "instruct" | "build") => {
    setState({ busy: true, error: "" });
    send({ type: "decide", jobId: item.id, action, text, remember }).catch((e) => setState({ busy: false, error: messageOf(e) }));
  };
  const dead = item.status === "dead";
  const plan = !!item.plan && !dead;
  const { body } = splitQuote(item.text);
  return (
    <Card theme={theme} accent>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name={dead ? "CircleAlert" : "Hand"} size={17} color={theme.colors.statusWarning} />
        <T theme={theme} bold size={14} style={{ flex: 1 }}>{dead ? tr`Agent chưa làm được việc ${item.requester} nhờ` : plan ? tr`Agent tìm ra lỗi, chờ bạn cho sửa` : tr`${item.requester} cần bạn trả lời`}</T>
        <IconButton theme={theme} icon="X" label={tr`Bỏ qua việc này`} disabled={state.busy} onPress={() => decide("dismiss")} />
      </View>
      <T theme={theme} tone="muted" size={14} numberOfLines={editing ? undefined : 2}>{(body || item.text).replace(/@agent-[a-z0-9_]+\s*/gi, "")}</T>
      {dead && item.reason ? <T theme={theme} tone="danger" size={13}>{item.reason}</T> : null}
      {plan ? <><T theme={theme}>{item.situation}</T><View style={{ backgroundColor: pageColor(theme.colors.surface0), borderRadius: 12, padding: 12 }}><T theme={theme} size={14}>{item.suggestion}</T></View></> : null}
      {editing ? (
        <>
          {item.situation && !plan ? <T theme={theme} tone="muted" size={13}>{item.situation}</T> : null}
          <TextInput
            accessibilityLabel={plan ? tr`Dặn thêm cho agent` : tr`Câu trả lời của bạn`} multiline value={text} onChangeText={setText} placeholder={plan ? tr`Ví dụ: đừng đổi hàm cũ, thêm nhánh riêng` : tr`Câu trả lời của bạn`} placeholderTextColor={theme.colors.foregroundMuted}
            style={[FONT, { color: theme.colors.foreground, backgroundColor: pageColor(theme.colors.surface0), borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, padding: 12, minHeight: 64, fontSize: 15, textAlignVertical: "top" }]}
          />
          {plan ? null : <Toggle theme={theme} label={tr`Agent nhớ câu này`} hint={tr`Lần sau gặp câu tương tự thì tự trả lời`} value={remember} onChange={setRemember} />}
        </>
      ) : text ? <T theme={theme}>{text}</T> : null}
      {state.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{state.error}</T> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {plan && !editing ? <Button theme={theme} kind="primary" icon="Wrench" label={tr`Cho sửa`} disabled={state.busy} onPress={() => decide("build")} /> : null}
        {plan ? <Button theme={theme} label={editing ? tr`Gửi lời dặn` : tr`Dặn thêm`} disabled={state.busy || (editing && !text.trim())} onPress={() => { if (editing) decide("instruct"); else setEditing(true); }} /> : null}
        {!plan && (editing || text) ? <Button theme={theme} kind="primary" label={tr`Gửi`} disabled={!text.trim() || state.busy} onPress={() => decide(item.suggestion && text === item.suggestion ? "approve" : "reply")} /> : null}
        {editing || plan ? null : <Button theme={theme} label={text ? tr`Sửa` : tr`Tự trả lời`} disabled={state.busy} onPress={() => setEditing(true)} />}
        {plan ? null : <Button theme={theme} label={tr`Agent làm lại`} disabled={state.busy} onPress={() => decide("retry")} />}
      </View>
    </Card>
  );
}

export function Chat({ theme, room, state, send, onInfo, onInvite, onBack }: { theme: Theme; room: Room; state: OfficeState; send: Send; onInfo(): void; onInvite(): void; onBack?: () => void }) {
  const draftKey = `${state.me.id}/${room.id}`;
  const [draft, setDraftState] = useState(drafts.get(draftKey) ?? "");
  const [pending, setPending] = useState<Pending[]>([]);
  const [held, setHeld] = useState<Message | null>(null);
  const [away, setAway] = useState(false);
  const [unreadFrom] = useState(() => (room.readId ? room.messages.find((m) => m.id > room.readId && m.role !== "system" && m.member_id !== state.me.id)?.id : undefined));
  const list = useRef<NativeScrollView>(null);
  const atEnd = useRef(true);
  const readSent = useRef(room.readId);
  const { frame, space } = useKeyboardSpace();
  const toast = useToast();

  const setDraft = (text: string) => { drafts.set(draftKey, text); setDraftState(text); };
  const nameOf = useMemo(() => { const names = new Map(state.members.map((m) => [m.id, m.name])); return (id: string) => names.get(id) ?? id; }, [state.members]);
  const agents = room.members.filter((m) => m.agentJoined);
  const working = room.jobs.filter((j) => RUNNING.includes(j.status));
  const inbox = state.inbox.filter((i) => i.room_id === room.id);
  const lastId = room.messages.at(-1)?.id ?? 0;
  const mineCanInvite = room.members.some((m) => m.id === state.me.id && m.canInvite);
  const talked = room.messages.some((m) => m.role !== "system");

  useEffect(() => {
    if (lastId <= readSent.current || AppState.currentState === "background") return;
    readSent.current = lastId;
    send({ type: "read", roomId: room.id, messageId: lastId }).catch(() => { readSent.current = 0; });
  }, [lastId, room.id]);

  const toEnd = (animated: boolean) => { atEnd.current = true; setAway(false); list.current?.scrollToEnd({ animated }); };
  const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
    atEnd.current = e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height < 80;
    if (away === atEnd.current) setAway(!atEnd.current);
  };

  const post = (text: string, key = Date.now()) => {
    setPending((p) => [...p.filter((x) => x.key !== key), { key, text, failed: null }]);
    atEnd.current = true;
    send({ type: "post", roomId: room.id, text }).then(
      () => setPending((p) => p.filter((x) => x.key !== key)),
      (e) => setPending((p) => p.map((x) => (x.key === key ? { ...x, failed: messageOf(e) } : x))),
    );
  };
  const submit = () => { const text = draft.trim(); if (text) { setDraft(""); post(text); } };

  // Gõ "@" thì gợi ý agent trong phòng.
  const typed = /(?:^|\s)@([\w-]*)$/.exec(draft)?.[1].toLowerCase();
  const picks = typed === undefined ? [] : agents.filter((a) => `agent-${a.id}`.includes(typed) || nameOf(a.id).toLowerCase().includes(typed));
  const call = (id: string) => setDraft(typed === undefined ? `@agent-${id} ${draft}` : draft.replace(/@[\w-]*$/, `@agent-${id} `));
  const quote = (m: Message) => m.text.split("\n").filter((l) => !l.startsWith(">")).join("\n").trim().slice(0, 300).split("\n").map((l) => `> ${l}`).join("\n");

  const subtitle = room.closed ? tr`Đã đóng` : tr`${room.members.length} người${agents.length ? tr`, ${agents.length} agent` : ""}`;
  return (
    <View ref={frame} collapsable={false} style={{ flex: 1, paddingBottom: space }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, minHeight: 52, borderBottomWidth: 1, borderColor: theme.colors.border }}>
        {onBack ? <IconButton theme={theme} icon={officeApp ? "ArrowLeft" : "List"} label={tr`Các phòng`} onPress={onBack} /> : <View style={{ width: 10 }} />}
        <Pressable accessibilityRole="button" accessibilityLabel={tr`Thông tin phòng ${room.name}`} onPress={onInfo} style={{ flex: 1, paddingVertical: 6, paddingHorizontal: 4 }}>
          <T theme={theme} bold numberOfLines={1}>{room.name}</T>
          <T theme={theme} tone="muted" size={12} numberOfLines={1}>{subtitle}</T>
        </Pressable>
        {mineCanInvite && !room.closed ? <IconButton theme={theme} icon="UserPlus" label={tr`Mời vào phòng`} onPress={onInvite} /> : null}
        <IconButton theme={theme} icon="EllipsisVertical" label={tr`Thông tin phòng`} onPress={onInfo} />
      </View>

      <View style={{ flex: 1 }}>
        <ScrollView
          ref={list} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end", paddingHorizontal: 12, paddingBottom: 14 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          scrollEventThrottle={64} onScroll={onScroll} onLayout={() => { if (atEnd.current) toEnd(false); }} onContentSizeChange={() => { if (atEnd.current) toEnd(false); }}
        >
          {talked ? null : (
            <View style={{ alignItems: "center", gap: 12, paddingVertical: 28, paddingHorizontal: 16 }}>
              <Icon name="MessagesSquare" size={34} color={theme.colors.foregroundMuted} />
              <T theme={theme} bold size={17}>{tr`Phòng mới`}</T>
              <T theme={theme} tone="muted" style={{ textAlign: "center" }}>{tr`Nhắn việc cần nhờ. Agent trong phòng xem trước, việc khó mới tới chủ của nó.`}</T>
              {mineCanInvite ? <Button theme={theme} icon="UserPlus" label={tr`Mời người vào phòng`} onPress={onInvite} /> : null}
            </View>
          )}
          {room.messages.map((m, i) => {
            const prev = room.messages[i - 1];
            const newDay = !prev || dayKey(prev.created) !== dayKey(m.created);
            const first = newDay || prev.role !== m.role || prev.member_id !== m.member_id || m.created - prev.created > GROUP_MS || m.id === unreadFrom;
            return (
              <View key={m.id}>
                {newDay ? <Divider theme={theme} label={dayName(m.created)} /> : null}
                {m.id === unreadFrom ? <Divider theme={theme} label={tr`Tin mới`} accent /> : null}
                {m.role === "system"
                  ? <T theme={theme} tone="muted" size={12} style={{ textAlign: "center", marginTop: 10, paddingHorizontal: 24 }}>{trText(m.text)}</T>
                  : <Bubble theme={theme} message={m} mine={m.member_id === state.me.id} first={first} onHold={() => setHeld(m)} />}
              </View>
            );
          })}
          {pending.map((p) => (
            <Pressable key={p.key} accessibilityRole="button" disabled={!p.failed} onPress={() => post(p.text, p.key)} style={{ alignSelf: "flex-end", maxWidth: "82%", marginTop: 8, gap: 3, alignItems: "flex-end" }}>
              <View style={{ borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: theme.colors.accent, opacity: 0.6 }}><Body theme={theme} text={p.text} agent={false} color={theme.colors.accentForeground} /></View>
              {p.failed ? <T theme={theme} tone="danger" size={12}>{p.failed}{tr`. Bấm để gửi lại`}</T> : null}
            </Pressable>
          ))}
          {working.map((j) => (
            <View key={j.id} accessibilityLiveRegion="polite" style={{ flexDirection: j.owner_id === state.me.id ? "row-reverse" : "row", alignItems: "center", gap: 8, marginTop: 12 }}>
              <Avatar theme={theme} id={j.owner_id} name={nameOf(j.owner_id)} size={32} bot />
              <T theme={theme} tone="muted" size={13}>{j.owner_id === state.me.id ? tr`Agent của bạn` : tr`Agent của ${nameOf(j.owner_id)}`} {j.status === "queued" ? tr`đang bận, sẽ xem ngay sau` : tr`đang xem...`}</T>
            </View>
          ))}
          {inbox.length ? <View style={{ gap: 12, marginTop: 16 }}>{inbox.map((i) => <Decision key={i.id} theme={theme} item={i} send={send} />)}</View> : null}
        </ScrollView>
        {away ? (
          <View style={{ position: "absolute", right: 14, bottom: 12 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={tr`Xuống tin mới nhất`} onPress={() => toEnd(true)} style={{ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface2, borderWidth: 1, borderColor: theme.colors.border }}>
              <Icon name="ChevronDown" size={20} color={theme.colors.foreground} />
            </Pressable>
          </View>
        ) : null}
      </View>

      {room.closed ? <View style={{ padding: 16, borderTopWidth: 1, borderColor: theme.colors.border }}><T theme={theme} tone="muted" style={{ textAlign: "center" }}>{tr`Phòng đã đóng, chỉ xem lại được.`}</T></View> : (
        <View style={{ borderTopWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 10, paddingVertical: 8, gap: 8 }}>
          {picks.length || (!draft && agents.length) ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
              {(picks.length ? picks : agents).map((a) => (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={tr`Gọi agent của ${nameOf(a.id)}`} onPress={() => call(a.id)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: theme.colors.surface1, borderWidth: 1, borderColor: theme.colors.border }}>
                  <Icon name="Bot" size={15} color={theme.colors.foreground} />
                  <T theme={theme} size={13}>{a.id === state.me.id ? tr`Hỏi agent của tôi` : tr`Hỏi agent của ${nameOf(a.id)}`}</T>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
            <TextInput
              accessibilityLabel={tr`Tin nhắn`} multiline numberOfLines={1} value={draft} onChangeText={setDraft} placeholder={agents.length ? tr`Nhắn tin, gõ @ để gọi agent` : tr`Nhắn tin`} placeholderTextColor={theme.colors.foregroundMuted}
              onKeyPress={(e) => {
                const key = e.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
                if (Platform.OS === "web" && key.key === "Enter" && !key.shiftKey && !key.isComposing) { e.preventDefault(); submit(); }
              }}
              style={[FONT, { flex: 1, color: theme.colors.foreground, backgroundColor: theme.colors.surface1, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 15, minHeight: 44, maxHeight: 140 }]}
            />
            <IconButton theme={theme} filled icon="ArrowUp" label={tr`Gửi`} disabled={!draft.trim()} onPress={submit} />
          </View>
        </View>
      )}

      <Modal title={tr`Tin nhắn`} open={!!held} onOpenChange={(open) => { if (!open) setHeld(null); }}>
        <Modal.Content>
          {held ? (
            <>
              <T theme={theme} tone="muted" numberOfLines={3}>{held.text}</T>
              <Button theme={theme} icon="Copy" label={tr`Chép`} onPress={() => { copyText(held.text).then(() => toast.show(tr`Đã chép`), (e) => toast.error(messageOf(e))); setHeld(null); }} />
              {room.closed ? null : <Button theme={theme} icon="Reply" label={tr`Trả lời tin này`} onPress={() => { setDraft(`${quote(held)}\n${draft}`); setHeld(null); }} />}
              {room.closed ? null : agents.filter((a) => a.id !== held.member_id || held.role !== "agent").map((a) => (
                <Button key={a.id} theme={theme} icon="Bot" label={a.id === state.me.id ? tr`Hỏi agent của tôi về tin này` : tr`Hỏi agent của ${nameOf(a.id)} về tin này`} onPress={() => { setDraft(`${quote(held)}\n@agent-${a.id} `); setHeld(null); }} />
              ))}
            </>
          ) : null}
        </Modal.Content>
      </Modal>
    </View>
  );
}
