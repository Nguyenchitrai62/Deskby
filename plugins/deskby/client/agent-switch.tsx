import { useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { saveAgent, type LocalAgent, type Room } from "../shared/deskby";
import type { Send } from "./data";
import { FolderBrowser } from "./folder-picker";
import { Button, T, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

/**
 * Bật tắt agent của mình trong một phòng, chạm một cái, không phải khai gì. Chưa có folder tri thức thì bật xong mới gợi ý chọn.
 * App nhớ riêng từng phòng; folder tri thức và quyền sửa mã thì chung, nằm ở "Agent của tôi".
 */
export function useAgentSwitch(theme: Theme, room: Room, agent: LocalAgent, send: Send, onSetup: () => void) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [offer, setOffer] = useState(false);
  const save = useRpc(saveAgent);
  const toast = useToast();
  const set = async (joined: boolean): Promise<boolean> => {
    setBusy(true);
    try {
      if (joined && !agent.on) await save({ on: true, engine: agent.engine, repo: agent.repo, hidden: agent.hidden, mode: agent.mode, repos: agent.repos, access: agent.access, hosts: agent.hosts });
      await send({ type: "agentJoined", roomId: room.id, joined });
      setOffer(joined);
      if (joined) toast.show(room.visibility === "open" ? tr`Đã bật. Ai trong phòng cũng hỏi được, agent chỉ trả lời, không sửa mã.` : tr`Đã bật agent trong phòng này`);
      return true;
    } catch (e) { toast.error(messageOf(e)); return false; } finally { setBusy(false); }
  };
  const choose = async (repo: string) => {
    setBusy(true);
    try {
      await save({ on: true, engine: agent.engine, repo, hidden: agent.hidden, mode: agent.mode, repos: agent.repos, access: agent.access, hosts: agent.hosts });
      setAsking(false);
      setOffer(false);
      toast.show(tr`Agent đã đọc được folder này`);
    } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); }
  };
  const setup = (
    <Modal title={tr`Agent đọc folder nào?`} open={asking} onOpenChange={setAsking}>
      <Modal.Content>
        <T theme={theme} tone="muted" size={13}>{tr`Agent đọc folder này để trả lời, người trong phòng hỏi được nội dung trong đó. File khoá và .env luôn bị bỏ ra.`}</T>
        {asking ? <FolderBrowser theme={theme} busy={busy} onPick={(path) => { void choose(path); }} /> : null}
        <Button theme={theme} label={tr`Chỉnh kỹ hơn`} onPress={() => { setAsking(false); onSetup(); }} />
      </Modal.Content>
    </Modal>
  );
  const useMachine = async () => {
    setBusy(true);
    try {
      await save({ on: true, engine: agent.engine, repo: agent.repo, hidden: agent.hidden, mode: agent.mode, repos: agent.repos, access: "machine", hosts: agent.hosts });
      toast.show(tr`Agent xem được máy này rồi. Máy ssh nào được vào thì chọn ở Agent của tôi.`);
    } catch (e) { toast.error(messageOf(e)); } finally { setBusy(false); }
  };
  // Phòng Mở thì agent chỉ đọc folder, nên không mời dùng máy ở đó.
  const next = !offer || !room.agentJoined ? null : agent.access !== "machine" && agent.engine === "claude" && room.visibility !== "open" ? "machine" as const : agent.repo ? null : "folder" as const;
  return { busy, set, setup, next, useMachine, ask: () => setAsking(true), later: () => setOffer(false) };
}
type Switch = ReturnType<typeof useAgentSwitch>;

export function AgentPill({ theme, on, compact, control }: { theme: Theme; on: boolean; compact: boolean; control: Switch }) {
  const color = on ? theme.colors.accentForeground : theme.colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="switch" accessibilityLabel={tr`Agent của tôi trong phòng này`} accessibilityState={{ checked: on, disabled: control.busy }} disabled={control.busy} onPress={() => { void control.set(!on); }}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: on ? theme.colors.accent : theme.colors.border, backgroundColor: on ? theme.colors.accent : "transparent", opacity: control.busy || pressed ? 0.6 : 1 })}
    >
      <Icon name="Bot" size={16} color={color} />
      <T theme={theme} size={13} style={{ color }}>{compact ? (on ? tr`Bật` : tr`Tắt`) : on ? tr`Agent của tôi: Bật` : tr`Agent của tôi: Tắt`}</T>
    </Pressable>
  );
}

function Strip({ theme, text, yes, onYes, onLater, disabled }: { theme: Theme; text: string; yes: string; onYes(): void; onLater(): void; disabled: boolean }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: theme.colors.surface1, borderBottomWidth: 1, borderColor: theme.colors.border }}>
      <T theme={theme} size={13} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>{text}</T>
      <Button theme={theme} small kind="primary" label={yes} disabled={disabled} onPress={onYes} />
      <Button theme={theme} small label={tr`Để sau`} disabled={disabled} onPress={onLater} />
    </View>
  );
}

/** Nhắc một lần khi mới vào phòng; trả lời rồi thì máy chủ nhớ, không hiện lại ở máy nào. Vừa bật mà chưa có folder thì gợi ý chọn. */
export function AgentHint({ theme, room, control }: { theme: Theme; room: Room; control: Switch }) {
  if (control.next === "machine") return <Strip theme={theme} text={tr`Agent đã bật, đang chỉ trả lời theo tài liệu. Cho nó xem máy này để tự kiểm tra tình trạng thật? Nó không sửa được gì.`} yes={tr`Cho xem máy`} onYes={() => { void control.useMachine(); }} onLater={control.later} disabled={control.busy} />;
  if (control.next === "folder") return <Strip theme={theme} text={tr`Chọn folder tri thức để agent biết bạn làm gì và tìm ở đâu.`} yes={tr`Chọn folder`} onYes={control.ask} onLater={control.later} disabled={control.busy} />;
  if (!room.agentHint) return null;
  return <Strip theme={theme} text={tr`Agent của bạn chưa ở trong phòng này.`} yes={tr`Bật`} onYes={() => { void control.set(true); }} onLater={() => { void control.set(false); }} disabled={control.busy} />;
}
