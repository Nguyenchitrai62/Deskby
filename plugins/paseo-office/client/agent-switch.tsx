import { useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { saveAgent, type LocalAgent, type Room } from "../shared/office";
import type { Send } from "./data";
import { Button, Field, T, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

/**
 * Bật tắt agent của mình trong một phòng, chạm một cái. Chưa cài lần nào thì hỏi đúng một thứ là folder cho agent đọc.
 * App nhớ riêng từng phòng; folder tri thức và quyền sửa mã thì chung, nằm ở "Agent của tôi".
 */
export function useAgentSwitch(theme: Theme, room: Room, agent: LocalAgent, send: Send, onSetup: () => void) {
  const [busy, setBusy] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const save = useRpc(saveAgent);
  const toast = useToast();
  const set = async (joined: boolean, repo = agent.repo): Promise<boolean> => {
    if (joined && !agent.on && !repo) { setFolder(""); return false; }
    setBusy(true);
    try {
      if (joined && !agent.on) await save({ on: true, engine: agent.engine, repo, hidden: agent.hidden, mode: agent.mode, repos: agent.repos });
      await send({ type: "agentJoined", roomId: room.id, joined });
      if (joined) toast.show(room.visibility === "open" ? tr`Đã bật. Ai trong phòng cũng hỏi được, agent chỉ trả lời, không sửa mã.` : tr`Đã bật agent trong phòng này`);
      return true;
    } catch (e) { toast.error(messageOf(e)); return false; } finally { setBusy(false); }
  };
  const setup = (
    <Modal title={tr`Agent đọc folder nào?`} open={folder !== null} onOpenChange={(open) => { if (!open) setFolder(null); }}>
      <Modal.Content>
        <Field theme={theme} label={tr`Folder tri thức`} placeholder="D:\\du-an\\tri-thuc" hint={tr`Đường dẫn trên máy tính của bạn. Agent đọc folder này để trả lời, người trong phòng hỏi được nội dung trong đó. File khoá và .env luôn bị bỏ ra.`} value={folder ?? ""} onChangeText={setFolder} />
        <Button theme={theme} kind="primary" icon="Bot" label={tr`Bật agent`} disabled={busy || !folder?.trim()} onPress={() => { void set(true, folder!.trim()).then((ok) => { if (ok) setFolder(null); }); }} />
        <Button theme={theme} label={tr`Chỉnh kỹ hơn`} onPress={() => { setFolder(null); onSetup(); }} />
      </Modal.Content>
    </Modal>
  );
  return { busy, set, setup };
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

/** Nhắc một lần khi mới vào phòng. Trả lời rồi thì máy chủ nhớ, không hiện lại ở máy nào. */
export function AgentHint({ theme, control }: { theme: Theme; control: Switch }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: theme.colors.surface1, borderBottomWidth: 1, borderColor: theme.colors.border }}>
      <T theme={theme} size={13} style={{ flexGrow: 1 }}>{tr`Agent của bạn chưa ở trong phòng này.`}</T>
      <Button theme={theme} kind="primary" label={tr`Bật`} disabled={control.busy} onPress={() => { void control.set(true); }} />
      <Button theme={theme} label={tr`Để sau`} disabled={control.busy} onPress={() => { void control.set(false); }} />
    </View>
  );
}
