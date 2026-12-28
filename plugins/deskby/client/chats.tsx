import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import type { AgentRef, PluginClientContext, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useAgent, useAgents, usePaseo, useRpc, useWorkspace, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon, Modal, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { deskbyApp } from "./app-update";
import { Approval } from "./approval";
import { removeChat } from "../shared/work";
import { Button, T, dayKey, messageOf } from "./ui";
import { tr } from "../shared/text.ts";

const DAY = 864e5;
const SHOWN = 30;
type Group = "needs" | "running" | "pinned" | "today" | "yesterday" | "week" | "older";
const ORDER: Group[] = ["needs", "running", "pinned", "today", "yesterday", "week", "older"];
const groupName = (g: Group) => ({ needs: tr`Cần bạn`, running: tr`Đang chạy`, pinned: tr`Đã ghim`, today: tr`Hôm nay`, yesterday: tr`Hôm qua`, week: tr`7 ngày qua`, older: tr`Cũ hơn` })[g];

/** Việc cần để ý trước, rồi chat đã ghim, rồi theo ngày. */
function groupOf(a: PluginAgentSnapshot, pinned: Set<string>): Group {
  if (a.requiresAttention && a.attentionReason !== "finished") return "needs";
  if (a.status === "running" || a.status === "initializing") return "running";
  if (pinned.has(a.workspace.key)) return "pinned";
  const at = Date.parse(a.lastActivityAt);
  if (dayKey(at) === dayKey(Date.now())) return "today";
  if (dayKey(at) === dayKey(Date.now() - DAY)) return "yesterday";
  return Date.now() - at < 7 * DAY ? "week" : "older";
}

const REMOVE_NOTE = () => tr`Phiên gốc trong Claude, Codex và file trên máy không bị đụng tới. Cần lại thì vào Mở phiên cũ để nhập.`;

/** Một chat một dòng: tên bên trái, bên phải là dấu trạng thái, không có gì thì là tên dự án. */
function ChatRow({ reference, active, theme, open }: { reference: AgentRef; active: boolean; theme: PluginSidebarViewProps["theme"]; open(ref: AgentRef): void }) {
  const agent = useAgent(reference);
  const workspace = useWorkspace(agent?.workspace ?? reference.id, (w) => ({ ref: w.ref, project: w.projectDisplayName, pinned: !!w.pinnedAt, asking: w.indicator === "needs_input" }));
  const paseo = usePaseo();
  const toast = useToast();
  const drop = useRpc(removeChat);
  const [menu, setMenu] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!agent) return null;
  const running = agent.status === "running" || agent.status === "initializing";
  // Chat đang mở xem thì Paseo không đánh dấu "cần để ý", nên phải hỏi thêm trạng thái của workspace.
  const asking = (agent.requiresAttention && agent.attentionReason === "permission") || (running && !!workspace?.asking);
  const needs = asking || (agent.requiresAttention && agent.attentionReason !== "finished");
  const fresh = agent.requiresAttention && agent.attentionReason === "finished";
  const title = agent.title?.trim() || tr`Chat chưa đặt tên`;
  const pin = () => {
    if (!workspace) return;
    setMenu(false);
    paseo.workspaces.ref(workspace.ref).setPinned(!workspace.pinned).then(() => toast.show(workspace.pinned ? tr`Đã bỏ ghim` : tr`Đã ghim`), (e: unknown) => toast.error(messageOf(e)));
  };
  const remove = async () => {
    setBusy(true);
    try { await drop({ agentId: reference.id }); toast.show(tr`Đã bỏ khỏi Deskby`); } catch (e) { toast.error(messageOf(e)); }
    setBusy(false);
    setMenu(false);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button" accessibilityLabel={title} accessibilityHint={tr`Giữ để ghim hoặc bỏ`} accessibilityState={{ selected: active }} onPress={() => open(reference)} onLongPress={() => { setSure(false); setMenu(true); }} delayLongPress={350}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 14, borderRadius: 14, backgroundColor: active || pressed ? theme.colors.surface2 : "transparent" })}
      >
        <T theme={theme} numberOfLines={1} bold={fresh || needs} size={16} style={{ flex: 1 }}>{title}</T>
        {needs ? <Icon name="Hand" size={16} color={theme.colors.statusWarning} />
          : running ? <ActivityIndicator size="small" color={theme.colors.foregroundMuted} />
            : fresh ? <View accessibilityLabel={tr`Có câu trả lời mới`} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: theme.colors.statusSuccess }} />
              : <T theme={theme} tone="muted" size={12} numberOfLines={1} style={{ maxWidth: 96 }}>{workspace?.project ?? ""}</T>}
      </Pressable>
      {asking ? <Approval theme={theme} agent={agent} /> : null}
      <Modal title={title} open={menu} onOpenChange={setMenu}>
        <Modal.Content>
          {sure ? (
            <>
              <T theme={theme}>{running ? tr`Bỏ chat này khỏi Deskby? Agent đang chạy sẽ dừng.` : tr`Bỏ chat này khỏi Deskby?`}</T>
              <T theme={theme} tone="muted" size={13}>{REMOVE_NOTE()}</T>
              <Button theme={theme} kind="danger" icon="Trash2" label={busy ? tr`Đang bỏ...` : tr`Bỏ`} disabled={busy} onPress={() => { void remove(); }} />
              <Button theme={theme} label={tr`Thôi`} disabled={busy} onPress={() => setMenu(false)} />
            </>
          ) : (
            <>
              <Button theme={theme} icon={workspace?.pinned ? "PinOff" : "Pin"} label={workspace?.pinned ? tr`Bỏ ghim` : tr`Ghim`} onPress={pin} />
              <Button theme={theme} kind="danger" icon="Trash2" label={tr`Bỏ khỏi Deskby`} onPress={() => setSure(true)} />
            </>
          )}
        </Modal.Content>
      </Modal>
    </>
  );
}

/** Danh sách chat thay cho cây dự án và nhánh git trong menu của Paseo. */
export const createChats = (client: PluginClientContext) => function Chats({ theme, active, navigation }: PluginSidebarViewProps) {
  const [all, setAll] = useState(false);
  const pinned = new Set(useWorkspaces({ where: (w) => !!w.pinnedAt }).map((w) => w.key));
  const groups = useAgents({ where: (a) => !a.background && !a.parentAgent, orderBy: ["lastActivityAt", "desc"], groupBy: (a) => groupOf(a, pinned) });
  const sorted = [...groups].sort((a, b) => ORDER.indexOf(a.key as Group) - ORDER.indexOf(b.key as Group));
  const total = sorted.reduce((sum, g) => sum + g.items.length, 0);
  let left = all ? total : SHOWN;
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 6, paddingBottom: 120 }}>
      {sorted.length ? null : <T theme={theme} tone="muted" style={{ padding: 16 }}>{tr`Chưa có chat nào. Bấm dấu + để bắt đầu.`}</T>}
      {sorted.map((g) => {
        const items = g.items.slice(0, Math.max(0, left));
        left -= g.items.length;
        return items.length ? (
          <View key={g.key} style={{ paddingTop: 16 }}>
            <T theme={theme} tone="muted" size={13} style={{ paddingHorizontal: 14, paddingBottom: 4 }}>{groupName(g.key as Group)}</T>
            {items.map((ref) => <ChatRow key={ref.key} reference={ref} theme={theme} active={active.agent?.key === ref.key} open={navigation.openAgent} />)}
          </View>
        ) : null;
      })}
      {!all && total > SHOWN ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 14 }}>
          <T theme={theme} tone="muted">{tr`Xem thêm ${total - SHOWN} chat cũ`}</T>
        </Pressable>
      ) : null}
      {deskbyApp ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={tr`Xem theo dự án`} onPress={() => { void client.sidebarView.selectDefault(); }} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 14, marginTop: 8 }}>
          <Icon name="FolderTree" size={16} color={theme.colors.foregroundMuted} />
          <T theme={theme} tone="muted" size={13}>{tr`Xem theo dự án và nhánh`}</T>
        </Pressable>
      )}
    </ScrollView>
  );
};
