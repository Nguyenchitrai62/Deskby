import Trash2 from "lucide-react-native/icons/trash";
import { router, usePathname } from "expo-router";
import { useCallback, type ComponentType, type ReactElement, type ReactNode } from "react";
import { withUnistyles } from "react-native-unistyles";
import { useToast } from "@/contexts/toast-context";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import type { Theme } from "@/styles/theme";
import { confirmDialog } from "@/utils/confirm-dialog";
import { parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import { isDeskbyApp } from "./index";
import { useDeskbyText } from "./text";

const ThemedTrash = withUnistyles(Trash2);
const mutedColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const removeIcon = <ThemedTrash size={14} uniProps={mutedColor} />;

/** Các agent đang có trong một chỗ làm. */
function agentsIn(serverId: string, workspaceId: string) {
  const agents = useSessionStore.getState().sessions[serverId]?.agents;
  return [...(agents?.values() ?? [])].filter((agent) => agent.workspaceId === workspaceId);
}

/**
 * Bỏ hẳn chat khỏi Deskby, khác với cất. Phiên gốc của Claude, Codex vẫn còn nên nhập lại được. Không
 * hiện với worktree: cất chỗ làm đó là xoá thư mục mã.
 */
export function RemoveChatItem({
  Item,
  serverId,
  workspaceId,
}: {
  Item: ComponentType<{
    leading: ReactElement;
    onSelect: () => void;
    testID: string;
    children: ReactNode;
  }>;
  serverId: string;
  workspaceId: string;
}): ReactElement | null {
  const text = useDeskbyText();
  const toast = useToast();
  const kind = useSessionStore(
    (state) => state.sessions[serverId]?.workspaces.get(workspaceId)?.workspaceKind,
  );
  const isOpen = parseHostWorkspaceRouteFromPathname(usePathname())?.workspaceId === workspaceId;
  const remove = useCallback(async () => {
    const agents = agentsIn(serverId, workspaceId);
    const running = agents.some((agent) => agent.status === "running");
    const confirmed = await confirmDialog({
      title: text("removeChatTitle"),
      message: `${running ? `${text("removeChatRunning")} ` : ""}${text("removeChatNote")}`,
      confirmLabel: text("removeChatConfirm"),
      cancelLabel: text("cancel"),
      destructive: true,
    });
    const client = getHostRuntimeStore().getClient(serverId);
    if (!confirmed || !client) return;
    try {
      for (const agent of agents) await client.deleteAgent(agent.id);
      await client.archiveWorkspace(workspaceId, undefined, { force: true });
      if (isOpen) router.dismissTo("/new");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }, [isOpen, serverId, text, toast, workspaceId]);
  const select = useCallback(() => void remove(), [remove]);
  if (!isDeskbyApp() || !kind || kind === "worktree") return null;
  return (
    <Item
      leading={removeIcon}
      onSelect={select}
      testID={`sidebar-workspace-menu-remove-${workspaceId}`}
    >
      {text("removeChat")}
    </Item>
  );
}
