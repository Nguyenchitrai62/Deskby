import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useAgent, usePaseo } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { suggestReplies } from "../shared/replies";
import { useOffice } from "./data";
import { useLastAnswer } from "./last-answer";
import { Button, Field, T, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

export function Chip({ theme, label, hint, icon, active, onPress }: { theme: Theme; label: string; hint?: string; icon?: string; active?: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ selected: active }} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 40, minWidth: 40, alignItems: "center", justifyContent: "center", paddingHorizontal: icon ? 11 : 16, borderRadius: 20, borderWidth: 1, borderColor: active ? theme.colors.accent : theme.colors.border, backgroundColor: active ? theme.colors.accent : pressed ? theme.colors.surface2 : theme.colors.surface1 })}
    >
      {icon ? <Icon name={icon} size={17} color={theme.colors.foregroundMuted} /> : <T theme={theme} size={14} style={active ? { color: theme.colors.accentForeground } : undefined}>{label}</T>}
    </Pressable>
  );
}

/** Các nút đáp nhanh cho câu agent vừa hỏi; bấm là gửi. */
export function ReplyChips({ theme, agent, answer, children }: { theme: Theme; agent: PluginAgentSnapshot; answer: string; children?: React.ReactNode }) {
  const paseo = usePaseo();
  const toast = useToast();
  const [sent, setSent] = useState("");
  const replies = sent === agent.lastActivityAt ? [] : suggestReplies(answer);
  if (!replies.length && !children) return null;
  const send = (text: string) => {
    setSent(agent.lastActivityAt);
    paseo.agents.ref(agent.ref).send(text).catch((e: unknown) => { setSent(""); toast.error(messageOf(e)); });
  };
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{replies.map((r) => <Chip key={r.label} theme={theme} label={r.label} hint={tr`Bấm là gửi luôn`} onPress={() => send(r.text)} />)}{children}</View>;
}

function ShareModal({ theme, hostId, answer, onClose }: { theme: Theme; hostId: string; answer: string; onClose(): void }) {
  const { view, send } = useOffice(hostId, null);
  const rooms = view.data?.state?.rooms.filter((r) => !r.closed) ?? [];
  const [roomId, setRoomId] = useState<number | null>(null);
  const [text, setText] = useState(answer.trim());
  const [state, setState] = useState({ busy: false, error: "" });
  const toast = useToast();
  const target = roomId ?? rooms[0]?.id;
  const share = async () => {
    setState({ busy: true, error: "" });
    try {
      await send({ type: "share", roomId: target!, text });
      toast.show(tr`Đã gửi vào phòng`);
      onClose();
    } catch (e) { setState({ busy: false, error: messageOf(e) }); }
  };
  return (
    <Modal title={tr`Gửi vào phòng Deskby`} open onOpenChange={(next) => { if (!next) onClose(); }}>
      <Modal.Content>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{rooms.map((r) => <Chip key={r.id} theme={theme} label={r.name} active={r.id === target} onPress={() => setRoomId(r.id)} />)}</View>
        <Field theme={theme} label={tr`Nội dung`} multiline hint={tr`Mọi người trong phòng đọc được. Mật khẩu và khoá tự được che.`} value={text} onChangeText={setText} />
        {state.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{state.error}</T> : null}
        <Button theme={theme} kind="primary" icon="Send" label={tr`Gửi`} disabled={!text.trim() || !target || state.busy} onPress={() => { void share(); }} />
      </Modal.Content>
    </Modal>
  );
}

/** Cuối chat đã làm xong: đáp nhanh, và chuyển câu trả lời sang phòng Office. */
export function QuickReplies({ theme, host, agentId }: PluginChatFooterItemProps) {
  const agent = useAgent(agentId);
  const answer = useLastAnswer(agent);
  const [sharing, setSharing] = useState(false);
  const hasRoom = !!useOffice(host.id, null).view.data?.state?.rooms.some((r) => !r.closed);
  if (!agent || !answer) return null;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 8 }}>
      <ReplyChips theme={theme} agent={agent} answer={answer}>{hasRoom ? <Chip theme={theme} label={tr`Gửi vào phòng Deskby`} icon="Forward" onPress={() => setSharing(true)} /> : null}</ReplyChips>
      {sharing ? <ShareModal theme={theme} hostId={host.id} answer={answer} onClose={() => setSharing(false)} /> : null}
    </View>
  );
}
