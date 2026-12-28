import { useRpc } from "@getpaseo/plugin/client";
import { Icon, Markdown, Modal, ScrollView, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { deskbyApp } from "./app-update";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type TextInput as NativeInput, AppState, Image, Linking, Platform, Pressable, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView as NativeScrollView } from "react-native";
import { getRoomFile, searchRoom, type Attachment, type InboxItem, type LocalAgent, type Message, type DeskbyState, type Room } from "../shared/deskby";
import type { Send } from "./data";
import { useKeyboardSpace } from "./keyboard";
import { AgentHint, AgentPill, useAgentSwitch } from "./agent-switch";
import { useRuns } from "./runs";
import { AskCard } from "./directory";
import { Avatar, Button, Card, FONT, IconButton, T, Toggle, clock, dayKey, dayName, messageOf, type Theme } from "./ui";
import { parseHumanBlocks, parseInline, type InlineSpan } from "../shared/format.ts";
import { tr, trText } from "../shared/text.ts";
import { pageColor } from "./look";

const RUNNING = ["web", "queued", "running"];
const GROUP_MS = 5 * 60000;
const drafts = new Map<string, string>(); // Đổi phòng rồi quay lại vẫn còn chữ đang gõ dở.
type Pending = { key: number; text: string; attachments?: Attachment[]; failed: string | null };
type PendingImage = Attachment & { preview: string };

/** Tách phần trích dẫn ở đầu tin: các dòng bắt đầu bằng ">". */
function splitQuote(text: string): { quote: string; body: string } {
  const lines = text.split("\n");
  let n = 0;
  while (n < lines.length && lines[n].startsWith(">")) n++;
  return { quote: lines.slice(0, n).map((l) => l.replace(/^>\s?/, "")).join("\n"), body: lines.slice(n).join("\n").trim() };
}

const MONO = Platform.select({ web: "Consolas, monospace", default: "monospace" });

function renderSpans(theme: Theme, spans: InlineSpan[], color: string): ReactNode[] {
  return spans.map((span, i) => {
    switch (span.kind) {
      case "text":
        return span.text;
      case "mention":
        return <T key={i} theme={theme} bold style={{ color }}>{span.text}</T>;
      case "code":
        return <T key={i} theme={theme} style={{ color, fontFamily: MONO, backgroundColor: "rgba(0, 0, 0, 0.14)" }}>{span.text}</T>;
      case "link":
        return <T key={i} theme={theme} accessibilityRole="link" onPress={() => void Linking.openURL(span.text)} style={{ color, textDecorationLine: "underline" }}>{span.text}</T>;
      case "bold":
        return <T key={i} theme={theme} bold style={{ color }}>{renderSpans(theme, span.children, color)}</T>;
      case "italic":
        return <T key={i} theme={theme} style={{ color, fontStyle: "italic" }}>{renderSpans(theme, span.children, color)}</T>;
      case "strike":
        return <T key={i} theme={theme} style={{ color, textDecorationLine: "line-through" }}>{renderSpans(theme, span.children, color)}</T>;
    }
  });
}

/** Tin người gõ: giữ nguyên chữ và xuống dòng, dựng khối mã, mã trong dòng, chữ đậm/nghiêng/gạch, link và tên agent. */
function HumanText({ theme, text, color }: { theme: Theme; text: string; color: string }) {
  return parseHumanBlocks(text).map((block, i) =>
    block.kind === "code"
      ? <View key={i} style={{ backgroundColor: "rgba(0, 0, 0, 0.14)", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 }}><T theme={theme} size={13} selectable={Platform.OS === "web"} style={{ color, fontFamily: MONO }}>{block.text}</T></View>
      : <T key={i} theme={theme} selectable={Platform.OS === "web"} style={{ color }}>{renderSpans(theme, parseInline(block.text), color)}</T>,
  );
}

function Body({ theme, text, color, agent }: { theme: Theme; text: string; color: string; agent: boolean }) {
  if (agent) return <Markdown>{text}</Markdown>;
  const { quote, body } = splitQuote(text);
  return (
    <View style={{ gap: 6 }}>
      {quote ? <View style={{ borderLeftWidth: 3, borderColor: color, paddingLeft: 8, opacity: 0.75 }}><T theme={theme} size={13} numberOfLines={3} style={{ color }}>{quote}</T></View> : null}
      <HumanText theme={theme} text={body} color={color} />
    </View>
  );
}

function RoomImage({ theme, roomId, file, onOpen }: { theme: Theme; roomId: number; file: Attachment; onOpen(url: string, name: string): void }) {
  const fetchFile = useRpc(getRoomFile);
  const { data } = useQuery({
    queryKey: ["deskby-file", roomId, file.id],
    queryFn: () => fetchFile({ roomId, fileId: file.id }),
    staleTime: Infinity,
  });
  if (!data?.dataUrl) {
    return (
      <View style={{ width: 200, height: 120, borderRadius: 12, backgroundColor: theme.colors.surface2, alignItems: "center", justifyContent: "center" }}>
        <Icon name="Image" size={22} color={theme.colors.foregroundMuted} />
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={file.name || tr`Ảnh đính kèm`} onPress={() => onOpen(data.dataUrl, file.name)}>
      <Image source={{ uri: data.dataUrl }} style={{ width: 220, height: 150, borderRadius: 12, backgroundColor: theme.colors.surface2 }} resizeMode="cover" />
    </Pressable>
  );
}

/** Tin của mình bên phải, màu nhấn. Agent của mình cũng bên phải vì nói thay mình, nhưng có viền và hình robot. Người khác bên trái. */
function Bubble({ theme, roomId, message, mine, first, online, onHold, onImage, onRun }: { theme: Theme; roomId: number; message: Message; mine: boolean; first: boolean; online?: boolean; onHold(): void; onImage(url: string, name: string): void; onRun?: () => void }) {
  const agent = message.role === "agent";
  const solid = mine && !agent;
  const name = message.name ?? "";
  const hasText = !!message.text.trim();
  const files = message.attachments ?? [];
  return (
    <View style={{ flexDirection: mine ? "row-reverse" : "row", gap: 8, marginTop: first ? 12 : 3 }}>
      {mine && !agent ? null : <View style={{ width: 32 }}>{first ? <Avatar theme={theme} id={message.member_id ?? ""} name={name} size={32} bot={agent} online={online} /> : null}</View>}
      <View style={{ maxWidth: "82%", flexShrink: 1, alignItems: mine ? "flex-end" : "flex-start", gap: 3 }}>
        {first || message.pinned ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            {message.pinned ? <Icon name="Pin" size={11} color={theme.colors.accent} /> : null}
            {first ? <T theme={theme} tone="muted" size={12}>{agent ? (mine ? tr`Agent của bạn` : tr`Agent của ${name}`) : mine ? "" : name}{mine && !agent ? "" : "  "}{clock(message.created)}</T> : null}
          </View>
        ) : null}
        <Pressable
          accessibilityHint={tr`Giữ để chép hoặc trả lời`} onLongPress={onHold} delayLongPress={300}
          style={{
            borderRadius: 18, paddingHorizontal: hasText ? 14 : 6, paddingVertical: hasText ? (agent ? 4 : 9) : 6, maxWidth: "100%", gap: 8,
            ...(first && (mine ? { borderTopRightRadius: 6 } : { borderTopLeftRadius: 6 })),
            backgroundColor: solid ? theme.colors.accent : agent ? theme.colors.surface1 : theme.colors.surface2,
            borderWidth: agent ? 1 : 0, borderColor: mine ? theme.colors.accent : theme.colors.border,
          }}
        >
          {hasText ? <Body theme={theme} text={message.text} agent={agent} color={solid ? theme.colors.accentForeground : theme.colors.foreground} /> : null}
          {files.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {files.map((f) => <RoomImage key={f.id} theme={theme} roomId={roomId} file={f} onOpen={onImage} />)}
            </View>
          ) : null}
        </Pressable>
        {onRun ? (
          <Pressable accessibilityRole="button" onPress={onRun} hitSlop={8} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, opacity: pressed ? 0.6 : 1 })}>
            <Icon name="ListTree" size={12} color={theme.colors.foregroundMuted} />
            <T theme={theme} tone="muted" size={12}>{tr`Xem agent đã làm gì`}</T>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Divider({ theme, label, accent }: { theme: Theme; label: string; accent?: boolean }) {
  const line = { flex: 1, height: 1, backgroundColor: accent ? theme.colors.accent : theme.colors.border } as const;
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 16, marginBottom: 4 }}><View style={line} /><T theme={theme} tone={accent ? "accent" : "muted"} size={12}>{label}</T><View style={line} /></View>;
}

/** Việc agent không tự quyết. Gọn 1 chạm: bấm cho phép agent trả lời / duyệt gửi ngay; muốn tự gõ mới mở ô nhập. */
export function Decision({ theme, item, send, onRun }: { theme: Theme; item: InboxItem; send: Send; onRun?: () => void }) {
  const [text, setText] = useState(item.plan ? "" : (item.suggestion ?? ""));
  const [editing, setEditing] = useState(false);
  const [remember, setRemember] = useState(false);
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  const decide = (action: "approve" | "reply" | "retry" | "dismiss" | "instruct" | "build") => {
    setState({ busy: true, error: "" });
    send({ type: "decide", jobId: item.id, action, text, remember }).catch((e) => setState({ busy: false, error: messageOf(e) }));
  };
  const dead = item.status === "dead";
  const plan = !!item.plan && !dead;
  const needsApproval = !plan && !dead && !item.suggestion;
  const { body } = splitQuote(item.text);
  return (
    <Card theme={theme} accent>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name={dead ? "CircleAlert" : "Hand"} size={17} color={theme.colors.statusWarning} />
        <T theme={theme} bold size={14} style={{ flex: 1 }}>
          {dead ? tr`Agent chưa làm được việc ${item.requester} nhờ` : plan ? tr`Agent tìm ra lỗi, chờ bạn cho sửa` : needsApproval ? tr`${item.requester} hỏi việc nhạy cảm, cần bạn duyệt` : tr`${item.requester} cần bạn duyệt câu trả lời`}
        </T>
        <IconButton theme={theme} icon="X" label={tr`Bỏ qua việc này`} disabled={state.busy} onPress={() => decide("dismiss")} />
      </View>
      <T theme={theme} tone="muted" size={14} numberOfLines={editing ? undefined : 3}>{(body || item.text).replace(/@agent-[a-z0-9_]+\s*/gi, "")}</T>
      {dead && item.reason ? <T theme={theme} tone="danger" size={13}>{item.reason}</T> : null}
      {item.situation && !plan ? <T theme={theme} tone="muted" size={13}>{item.situation}</T> : null}
      {plan ? <><T theme={theme}>{item.situation}</T><View style={{ backgroundColor: pageColor(theme.colors.surface0), borderRadius: 12, padding: 12 }}><T theme={theme} size={14}>{item.suggestion}</T></View></> : null}
      {editing ? (
        <>
          <TextInput
            accessibilityLabel={plan ? tr`Dặn thêm cho agent` : tr`Câu trả lời của bạn`} multiline value={text} onChangeText={setText} placeholder={plan ? tr`Ví dụ: đừng đổi hàm cũ, thêm nhánh riêng` : tr`Câu trả lời của bạn`} placeholderTextColor={theme.colors.foregroundMuted}
            style={[FONT, { color: theme.colors.foreground, backgroundColor: pageColor(theme.colors.surface0), borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, padding: 12, minHeight: 64, fontSize: 15, textAlignVertical: "top" }]}
          />
          {plan ? null : <Toggle theme={theme} label={tr`Agent nhớ câu này`} hint={tr`Lần sau gặp câu tương tự thì tự trả lời`} value={remember} onChange={setRemember} />}
        </>
      ) : !plan && text ? <View style={{ backgroundColor: pageColor(theme.colors.surface0), borderRadius: 12, padding: 12 }}><T theme={theme} size={14}>{text}</T></View> : null}
      {state.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{state.error}</T> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {plan && !editing ? <Button theme={theme} kind="primary" icon="Wrench" label={tr`Cho sửa`} disabled={state.busy} onPress={() => decide("build")} /> : null}
        {plan ? <Button theme={theme} label={editing ? tr`Gửi lời dặn` : tr`Dặn thêm`} disabled={state.busy || (editing && !text.trim())} onPress={() => { if (editing) decide("instruct"); else setEditing(true); }} /> : null}
        {needsApproval && !editing ? <Button theme={theme} kind="primary" icon="Check" label={tr`Cho phép agent trả lời`} disabled={state.busy} onPress={() => decide("retry")} /> : null}
        {!plan && !dead && !editing && item.suggestion ? <Button theme={theme} kind="primary" icon="Send" label={tr`Duyệt và gửi`} disabled={state.busy} onPress={() => decide("approve")} /> : null}
        {!plan && editing ? <Button theme={theme} kind="primary" label={tr`Gửi`} disabled={!text.trim() || state.busy} onPress={() => decide(item.suggestion && text === item.suggestion ? "approve" : "reply")} /> : null}
        {editing ? <Button theme={theme} label={tr`Huỷ`} disabled={state.busy} onPress={() => setEditing(false)} /> : null}
        {!editing && !plan ? <Button theme={theme} label={item.suggestion ? tr`Sửa` : tr`Tự trả lời`} disabled={state.busy} onPress={() => setEditing(true)} /> : null}
        {!editing && !plan && !needsApproval ? <Button theme={theme} label={dead ? tr`Thử lại` : tr`Agent làm lại`} disabled={state.busy} onPress={() => decide("retry")} /> : null}
        {!editing && onRun ? <Button theme={theme} icon="ListTree" label={tr`Xem agent đã làm gì`} onPress={onRun} /> : null}
      </View>
    </Card>
  );
}

/** Trên web, đo chiều cao chữ thì ra cả chiều cao ô, nên ô chỉ phình chứ không co. Để trình duyệt tự co theo chữ. */
const WEB_GROW = Platform.OS === "web" ? ({ fieldSizing: "content", height: "auto" } as object) : null;
const WEB_ONE_LINE = Platform.OS === "web" ? { rows: 1 } : null;

export function Chat({ theme, hostId, onRun, room, state, agent, send, onInfo, onInvite, onSetupAgent, onBack }: { theme: Theme; hostId: string; onRun(id: string): void; room: Room; state: DeskbyState; agent: LocalAgent; send: Send; onInfo(): void; onInvite(): void; onSetupAgent(): void; onBack?: () => void }) {
  const agentSwitch = useAgentSwitch(theme, room, agent, send, onSetupAgent);
  const [wake, setWake] = useState(false); // Gọi agent của mình lúc nó đang tắt ở phòng này.
  const [erase, setErase] = useState(false);
  const draftKey = `${state.me.id}/${room.id}`;
  const [draft, setDraftState] = useState(drafts.get(draftKey) ?? "");
  const [inputHeight, setInputHeight] = useState(44);
  const [pending, setPending] = useState<Pending[]>([]);
  const [pendingFiles, setPendingFiles] = useState<PendingImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [held, setHeld] = useState<Message | null>(null);
  const [showPinned, setShowPinned] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [searchResults, setSearchResults] = useState<Message[]>([]);
  const [searching, setSearching] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
  const [away, setAway] = useState(false);
  const [unreadFrom] = useState(() => (room.readId ? room.messages.find((m) => m.id > room.readId && m.role !== "system" && m.member_id !== state.me.id)?.id : undefined));
  const list = useRef<NativeScrollView>(null);
  const atEnd = useRef(true);
  const readSent = useRef(room.readId);
  const { frame, space } = useKeyboardSpace();
  const inputBox = useRef<NativeInput>(null);
  const toast = useToast();
  const runSearch = useRpc(searchRoom);

  const setDraft = (text: string) => { drafts.set(draftKey, text); setDraftState(text); if (!text) setInputHeight(44); };
  const memberMap = useMemo(() => new Map(state.members.map((m) => [m.id, m])), [state.members]);
  // Tên theo phòng: máy chủ đã kèm mã cho người trùng tên.
  const nameOf = useMemo(() => { const names = new Map(room.members.map((m) => [m.id, m.name])); return (id: string) => names.get(id) ?? memberMap.get(id)?.name ?? id; }, [memberMap, room.members]);
  const agents = room.members.filter((m) => m.agentJoined);
  const onlineCount = room.members.filter((m) => memberMap.get(m.id)?.online).length;
  const pinnedList = room.pinned ?? [];
  const working = room.jobs.filter((j) => RUNNING.includes(j.status));
  // Tin của agent mình thì mở được nhật ký; ghép theo câu đã gửi vì máy chủ không biết gì về nhật ký.
  const runs = useRuns(hostId, working.some((j) => j.owner_id === state.me.id));
  const openRun = (jobId: number) => { const run = runs.find((r) => r.id.startsWith(`${jobId}-`)); return run && (() => onRun(run.id)); };
  const runOf = (m: Message) => (m.role === "agent" && m.member_id === state.me.id ? runs.find((r) => r.room === room.name && r.answer && m.text.trim().startsWith(r.answer.trim().slice(0, 300))) : undefined);
  const inbox = state.inbox.filter((i) => i.room_id === room.id);
  const roomAsks = (state.asks ?? []).filter((a) => a.room_id === room.id);
  const lastId = room.messages.at(-1)?.id ?? 0;
  const mineCanInvite = room.admin || room.visibility !== "hidden";
  const talked = room.messages.some((m) => m.role !== "system");

  useEffect(() => {
    if (lastId <= readSent.current || AppState.currentState === "background") return;
    readSent.current = lastId;
    send({ type: "read", roomId: room.id, messageId: lastId }).catch(() => { readSent.current = 0; });
  }, [lastId, room.id]);

  // Hỗ trợ dán ảnh trực tiếp bằng Ctrl+V trên bản PC/Web.
  type WebFile = { type: string; size: number; name?: string };
  const uploadWebFiles = async (files: WebFile[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    const slots = 3 - pendingFiles.length;
    if (slots <= 0) { toast.error(tr`Tối đa 3 ảnh mỗi tin nhắn`); return; }
    setUploading(true);
    try {
      const ReaderCtor = (globalThis as { FileReader?: new () => { result: unknown; onload: (() => void) | null; onerror: (() => void) | null; readAsDataURL(f: WebFile): void } }).FileReader;
      if (!ReaderCtor) { setUploading(false); return; }
      for (const file of imgs.slice(0, slots)) {
        if (file.size > 5 * 1024 * 1024) { toast.error(tr`Ảnh quá lớn (tối đa 5 MB)`); continue; }
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new ReaderCtor();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(new Error("Không đọc được ảnh"));
          reader.readAsDataURL(file);
        });
        const res = await send({ type: "uploadImage", roomId: room.id, data, name: file.name || "image.png" });
        if (res.file) setPendingFiles((prev) => [...prev.slice(0, 2), { ...res.file!, preview: data }]);
      }
    } catch (e) { toast.error(messageOf(e)); }
    setUploading(false);
  };

  useEffect(() => {
    const win = globalThis as { addEventListener?(t: string, fn: (e: unknown) => void): void; removeEventListener?(t: string, fn: (e: unknown) => void): void };
    if (Platform.OS !== "web" || room.closed || !win.addEventListener) return;
    const onPaste = (raw: unknown) => {
      const e = raw as { preventDefault?(): void; clipboardData?: { items?: Iterable<{ type: string; getAsFile(): WebFile | null }> } };
      const files = [...(e.clipboardData?.items ?? [])].filter((it) => it.type.startsWith("image/")).map((it) => it.getAsFile()).filter((f): f is WebFile => !!f);
      if (files.length) { e.preventDefault?.(); void uploadWebFiles(files); }
    };
    win.addEventListener("paste", onPaste);
    return () => win.removeEventListener?.("paste", onPaste);
  }, [room.id, room.closed, pendingFiles.length]);

  const pickWebImages = () => {
    const doc = (globalThis as { document?: { createElement(tag: string): { type: string; accept: string; multiple: boolean; files: Iterable<WebFile> | null; onchange: (() => void) | null; click(): void } } }).document;
    if (Platform.OS !== "web" || !doc) return;
    const input = doc.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif";
    input.multiple = true;
    input.onchange = () => { if (input.files) void uploadWebFiles([...input.files]); };
    input.click();
  };

  useEffect(() => {
    if (!showSearch) return;
    const q = searchText.trim();
    if (!q) { setSearchResults([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      runSearch({ roomId: room.id, q }).then(
        (res) => { if (!cancelled) { setSearchResults(res.messages); setSearching(false); } },
        (e) => { if (!cancelled) { setSearching(false); toast.error(messageOf(e)); } },
      );
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [showSearch, searchText, room.id]);

  const toEnd = (animated: boolean) => { atEnd.current = true; setAway(false); list.current?.scrollToEnd({ animated }); };
  const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
    atEnd.current = e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height < 80;
    if (away === atEnd.current) setAway(!atEnd.current);
  };

  const post = (text: string, attachments?: Attachment[], key = Date.now()) => {
    setPending((p) => [...p.filter((x) => x.key !== key), { key, text, attachments, failed: null }]);
    atEnd.current = true;
    send({ type: "post", roomId: room.id, text, ...(attachments?.length ? { attachments } : {}) }).then(
      () => setPending((p) => p.filter((x) => x.key !== key)),
      (e) => setPending((p) => p.map((x) => (x.key === key ? { ...x, failed: messageOf(e) } : x))),
    );
  };
  const callsMine = new RegExp(`@agent-${state.me.id}(?![a-z0-9_])`, "i");
  const submit = (asked = false) => {
    const text = draft.trim();
    if (!asked && !room.agentJoined && callsMine.test(text)) { setWake(true); return; }
    const files = pendingFiles.map(({ id, mime, name }) => ({ id, mime, name }));
    if (!text && !files.length) return;
    setDraft("");
    setPendingFiles([]);
    post(text, files.length ? files : undefined);
  };

  // Gõ "@" thì gợi ý agent và thành viên trong phòng (kiểu Facebook: xoá "@" là ẩn gợi ý ngay).
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
  const typed = /(?:^|\s)@([^\s@]*)$/.exec(draft)?.[1];
  const query = typed === undefined ? undefined : fold(typed);
  // Agent của mình luôn gọi được, kể cả khi đang tắt: gửi thì app hỏi bật.
  const callable = agent.on && !room.agentJoined ? [...agents, { id: state.me.id }] : agents;
  const picks = query === undefined ? [] : callable.filter((a) => fold(`agent-${a.id} ${nameOf(a.id)}`).includes(query));
  const peoplePicks = query === undefined ? [] : room.members.filter((m) => m.id !== state.me.id && fold(`${m.id} ${nameOf(m.id)}`).includes(query));
  // Bấm gợi ý xong thì gõ tiếp ngay sau tên: đưa con trỏ về cuối, không thì chữ bị chèn lên trước.
  const put = (text: string) => {
    setDraft(text);
    setTimeout(() => {
      const box = inputBox.current as (NativeInput & { setSelectionRange?(from: number, to: number): void }) | null;
      box?.focus();
      if (box?.setSelectionRange) box.setSelectionRange(text.length, text.length);
      else box?.setSelection?.(text.length, text.length);
    }, 30);
  };
  const call = (id: string) => put(draft.replace(/@[^\s@]*$/, `@agent-${id} `));
  const callPerson = (id: string) => put(draft.replace(/@[^\s@]*$/, `@${nameOf(id)} `));
  const quote = (m: Message) => m.text.split("\n").filter((l) => !l.startsWith(">")).join("\n").trim().slice(0, 300).split("\n").map((l) => `> ${l}`).join("\n");

  const subtitle = room.closed
    ? tr`Đã đóng`
    : tr`${room.members.length} người${onlineCount ? tr`, ${onlineCount} trực tuyến` : ""}${agents.length ? tr`, ${agents.length} agent` : ""}`;
  return (
    <View ref={frame} collapsable={false} style={{ flex: 1, paddingBottom: space }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, minHeight: 52, borderBottomWidth: 1, borderColor: theme.colors.border }}>
        {onBack ? <IconButton theme={theme} icon={deskbyApp ? "ArrowLeft" : "List"} label={tr`Các phòng`} onPress={onBack} /> : <View style={{ width: 10 }} />}
        <Pressable accessibilityRole="button" accessibilityLabel={tr`Thông tin phòng ${room.name}`} onPress={onInfo} style={{ flex: 1, paddingVertical: 6, paddingHorizontal: 4 }}>
          <T theme={theme} bold numberOfLines={1}>{room.name}</T>
          <T theme={theme} tone="muted" size={12} numberOfLines={1}>{subtitle}</T>
        </Pressable>
        {room.closed ? null : <AgentPill theme={theme} on={room.agentJoined} compact={!!onBack} control={agentSwitch} />}
        <IconButton theme={theme} icon="Search" label={tr`Tìm tin nhắn`} onPress={() => { setSearchText(""); setSearchResults([]); setShowSearch(true); }} />
        {mineCanInvite && !room.closed ? <IconButton theme={theme} icon="UserPlus" label={tr`Mời vào phòng`} onPress={onInvite} /> : null}
        <IconButton theme={theme} icon="EllipsisVertical" label={tr`Thông tin phòng`} onPress={onInfo} />
      </View>

      {room.closed ? null : <AgentHint theme={theme} room={room} control={agentSwitch} />}
      {pinnedList.length ? (
        <Pressable accessibilityRole="button" accessibilityLabel={tr`Tin đã ghim`} onPress={() => setShowPinned(true)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: theme.colors.surface1, borderBottomWidth: 1, borderColor: theme.colors.border }}>
          <Icon name="Pin" size={14} color={theme.colors.accent} />
          <T theme={theme} size={13} numberOfLines={1} style={{ flex: 1 }}>
            {pinnedList[0].text.replace(/\s+/g, " ").trim() || tr`[Ảnh]`}
          </T>
          {pinnedList.length > 1 ? <T theme={theme} tone="muted" size={12}>{pinnedList.length}</T> : null}
          <Icon name="ChevronRight" size={14} color={theme.colors.foregroundMuted} />
        </Pressable>
      ) : null}

      <View style={{ flex: 1 }}>
        <ScrollView
          ref={list} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end", paddingHorizontal: 14, paddingBottom: 14, maxWidth: 860, width: "100%", alignSelf: "center" }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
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
                  : m.deleted ? <T theme={theme} tone="muted" size={12} style={{ textAlign: "center", marginTop: 10 }}>{tr`Tin của ${m.name ?? ""} đã bị xoá`}</T>
                  : <Bubble theme={theme} roomId={room.id} message={m} mine={m.member_id === state.me.id} first={first} online={m.member_id ? memberMap.get(m.member_id)?.online : false} onHold={() => setHeld(m)} onImage={(url, name) => setLightbox({ url, name })} onRun={((run) => (run ? () => onRun(run.id) : undefined))(runOf(m))} />}
              </View>
            );
          })}
          {pending.map((p) => (
            <Pressable key={p.key} accessibilityRole="button" disabled={!p.failed} onPress={() => post(p.text, p.attachments, p.key)} style={{ alignSelf: "flex-end", maxWidth: "82%", marginTop: 8, gap: 3, alignItems: "flex-end" }}>
              <View style={{ borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: theme.colors.accent, opacity: 0.6 }}>
                <Body theme={theme} text={p.text || tr`[Ảnh]`} agent={false} color={theme.colors.accentForeground} />
              </View>
              {p.failed ? <T theme={theme} tone="danger" size={12}>{p.failed}{tr`. Bấm để gửi lại`}</T> : null}
            </Pressable>
          ))}
          {working.map((j) => (
            <View key={j.id} accessibilityLiveRegion="polite" style={{ flexDirection: j.owner_id === state.me.id ? "row-reverse" : "row", alignItems: "center", gap: 8, marginTop: 12 }}>
              <Avatar theme={theme} id={j.owner_id} name={nameOf(j.owner_id)} size={32} bot />
              <T theme={theme} tone="muted" size={13}>{j.owner_id === state.me.id ? tr`Agent của bạn` : tr`Agent của ${nameOf(j.owner_id)}`} {j.status === "queued" ? tr`đang bận, sẽ xem ngay sau` : tr`đang xem...`}</T>
              {((run) => (run ? <Button theme={theme} small icon="ListTree" label={run.count ? tr`${run.count} thao tác` : tr`Xem`} onPress={() => onRun(run.id)} /> : null))(j.owner_id === state.me.id ? runs.find((r) => r.id.startsWith(`${j.id}-`) && r.status === "running") : undefined)}
            </View>
          ))}
          {roomAsks.length ? <View style={{ gap: 10, marginTop: 14 }}>{roomAsks.map((a) => <AskCard key={a.id} theme={theme} ask={a} send={send} />)}</View> : null}
          {inbox.length ? <View style={{ gap: 12, marginTop: 16 }}>{inbox.map((i) => <Decision key={`${i.id}-${i.status}-${i.suggestion ?? ""}`} theme={theme} item={i} send={send} onRun={openRun(i.id)} />)}</View> : null}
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
        <View style={{ borderTopWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 10, paddingVertical: 8 }}>
          <View style={{ maxWidth: 860, width: "100%", alignSelf: "center", gap: 8 }}>
          {typed !== undefined && (picks.length || peoplePicks.length) ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
              {picks.map((a) => (
                <Pressable key={`bot-${a.id}`} accessibilityRole="button" accessibilityLabel={tr`Gọi agent của ${nameOf(a.id)}`} onPress={() => call(a.id)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: theme.colors.surface1, borderWidth: 1, borderColor: theme.colors.border }}>
                  <Icon name="Bot" size={15} color={theme.colors.foreground} />
                  <T theme={theme} size={13}>{a.id === state.me.id ? tr`Hỏi agent của tôi` : tr`Hỏi agent của ${nameOf(a.id)}`}</T>
                </Pressable>
              ))}
              {peoplePicks.map((m) => (
                <Pressable key={`user-${m.id}`} accessibilityRole="button" accessibilityLabel={nameOf(m.id)} onPress={() => callPerson(m.id)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: theme.colors.surface1, borderWidth: 1, borderColor: theme.colors.border }}>
                  <Icon name="AtSign" size={14} color={memberMap.get(m.id)?.online ? theme.colors.statusSuccess : theme.colors.foregroundMuted} />
                  <T theme={theme} size={13}>{nameOf(m.id)}</T>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {pendingFiles.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {pendingFiles.map((f) => (
                <View key={f.id} style={{ position: "relative" }}>
                  <Image source={{ uri: f.preview }} style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: theme.colors.surface2 }} resizeMode="cover" />
                  <Pressable accessibilityRole="button" accessibilityLabel={tr`Bỏ ảnh này`} onPress={() => setPendingFiles((prev) => prev.filter((x) => x.id !== f.id))}
                    style={{ position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: theme.colors.surface0, borderWidth: 1, borderColor: theme.colors.border, alignItems: "center", justifyContent: "center" }}>
                    <Icon name="X" size={12} color={theme.colors.foreground} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
            {Platform.OS === "web" ? <IconButton theme={theme} icon="ImagePlus" label={tr`Gửi ảnh`} disabled={uploading || pendingFiles.length >= 3} onPress={pickWebImages} /> : null}
            <TextInput
              ref={inputBox} accessibilityLabel={tr`Tin nhắn`} multiline scrollEnabled {...WEB_ONE_LINE} value={draft} onChangeText={setDraft} placeholder={agents.length ? tr`Nhắn tin, gõ @ để gọi agent` : tr`Nhắn tin`} placeholderTextColor={theme.colors.foregroundMuted}
              onContentSizeChange={(e) => {
                const h = Math.ceil(e.nativeEvent.contentSize.height) + 20;
                setInputHeight(Math.min(140, Math.max(44, h)));
              }}
              onKeyPress={(e) => {
                const key = e.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
                if (Platform.OS === "web" && key.key === "Enter" && !key.shiftKey && !key.isComposing) { e.preventDefault(); submit(); }
              }}
              style={[FONT, { flex: 1, color: theme.colors.foreground, backgroundColor: theme.colors.surface1, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 15, minHeight: 44, maxHeight: 140, textAlignVertical: "top" }, WEB_GROW ?? { height: draft ? inputHeight : 44 }]}
            />
            <IconButton theme={theme} filled icon="ArrowUp" label={tr`Gửi`} disabled={uploading || (!draft.trim() && !pendingFiles.length)} onPress={() => submit()} />
          </View>
          </View>
        </View>
      )}

      <Modal title={tr`Tin nhắn`} open={!!held} onOpenChange={(open) => { if (!open) { setHeld(null); setErase(false); } }}>
        <Modal.Content>
          {held ? (
            <>
              <T theme={theme} tone="muted" numberOfLines={3}>{held.text || tr`[Ảnh]`}</T>
              {held.text ? <Button theme={theme} icon="Copy" label={tr`Chép`} onPress={() => { copyText(held.text).then(() => toast.show(tr`Đã chép`, { variant: "success" }), (e) => toast.error(messageOf(e))); setHeld(null); }} /> : null}
              {room.closed ? null : (
                <Button theme={theme} icon="Pin" label={held.pinned ? tr`Bỏ ghim tin này` : tr`Ghim tin này`} onPress={() => {
                  const next = !held.pinned;
                  send({ type: "pin", roomId: room.id, messageId: held.id, pinned: next }).then(() => toast.show(next ? tr`Đã ghim` : tr`Đã bỏ ghim`), (e) => toast.error(messageOf(e)));
                  setHeld(null);
                }} />
              )}
              {room.closed ? null : <Button theme={theme} icon="Reply" label={tr`Trả lời tin này`} onPress={() => { put(`${quote(held)}\n${draft}`); setHeld(null); }} />}
              {room.closed ? null : agents.filter((a) => a.id !== held.member_id || held.role !== "agent").map((a) => (
                <Button key={a.id} theme={theme} icon="Bot" label={a.id === state.me.id ? tr`Hỏi agent của tôi về tin này` : tr`Hỏi agent của ${nameOf(a.id)} về tin này`} onPress={() => { put(`${quote(held)}\n@agent-${a.id} `); setHeld(null); }} />
              ))}
              {held.member_id === state.me.id || room.admin ? (
                <Button theme={theme} kind="danger" icon="Trash2" label={erase ? tr`Bấm lần nữa để xoá hẳn với mọi người` : tr`Xoá tin này`} onPress={() => {
                  if (!erase) { setErase(true); return; }
                  send({ type: "deleteMessage", roomId: room.id, messageId: held.id }).catch((e) => toast.error(messageOf(e)));
                  setHeld(null); setErase(false);
                }} />
              ) : null}
            </>
          ) : null}
        </Modal.Content>
      </Modal>

      {agentSwitch.setup}
      <Modal title={tr`Bật agent trong phòng này?`} open={wake} onOpenChange={setWake}>
        <Modal.Content>
          <T theme={theme}>{tr`Bạn đang gọi agent của mình nhưng nó chưa ở trong phòng này.`}</T>
          <Button theme={theme} kind="primary" icon="Bot" label={tr`Bật và gửi`} disabled={agentSwitch.busy} onPress={() => { void agentSwitch.set(true).then((ok) => { setWake(false); if (ok) submit(true); }); }} />
          <Button theme={theme} label={tr`Cứ gửi, không bật`} onPress={() => { setWake(false); submit(true); }} />
        </Modal.Content>
      </Modal>

      <Modal title={tr`Tin đã ghim`} open={showPinned} onOpenChange={setShowPinned}>
        <Modal.Content>
          {pinnedList.length ? pinnedList.map((m) => (
            <Card key={m.id} theme={theme}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <T theme={theme} bold size={13}>{m.role === "agent" ? tr`Agent của ${m.name ?? ""}` : (m.name ?? "")}</T>
                <T theme={theme} tone="muted" size={12}>{dayName(m.created)} {clock(m.created)}</T>
              </View>
              <T theme={theme} size={14}>{m.text || tr`[Ảnh]`}</T>
              {room.closed ? null : (
                <Button theme={theme} icon="PinOff" label={tr`Bỏ ghim`} onPress={() => {
                  send({ type: "pin", roomId: room.id, messageId: m.id, pinned: false }).then(() => toast.show(tr`Đã bỏ ghim`), (e) => toast.error(messageOf(e)));
                }} />
              )}
            </Card>
          )) : <T theme={theme} tone="muted">{tr`Chưa có tin nào được ghim.`}</T>}
        </Modal.Content>
      </Modal>

      <Modal title={tr`Tìm tin nhắn`} open={showSearch} onOpenChange={setShowSearch}>
        <Modal.Content>
          <TextInput
            accessibilityLabel={tr`Tìm tin nhắn`} value={searchText} onChangeText={setSearchText} placeholder={tr`Nhập từ khoá cần tìm...`} placeholderTextColor={theme.colors.foregroundMuted}
            style={[FONT, { color: theme.colors.foreground, backgroundColor: theme.colors.surface1, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15 }]}
          />
          {searching ? <T theme={theme} tone="muted" size={13}>{tr`Đang tìm...`}</T> : null}
          {!searching && searchText.trim() && !searchResults.length ? <T theme={theme} tone="muted" size={13}>{tr`Không thấy tin nào khớp.`}</T> : null}
          {searchResults.map((m) => (
            <Card key={m.id} theme={theme}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <T theme={theme} bold size={13}>{m.role === "agent" ? tr`Agent của ${m.name ?? ""}` : (m.name ?? "")}</T>
                <T theme={theme} tone="muted" size={12}>{dayName(m.created)} {clock(m.created)}</T>
              </View>
              <T theme={theme} size={14} numberOfLines={4}>{m.text}</T>
            </Card>
          ))}
        </Modal.Content>
      </Modal>

      <Modal title={lightbox?.name || tr`Ảnh đính kèm`} open={!!lightbox} onOpenChange={(open) => { if (!open) setLightbox(null); }}>
        <Modal.Content>
          {lightbox ? <Image source={{ uri: lightbox.url }} style={{ width: "100%", height: 360, borderRadius: 12, backgroundColor: theme.colors.surface2 }} resizeMode="contain" /> : null}
        </Modal.Content>
      </Modal>
    </View>
  );
}
