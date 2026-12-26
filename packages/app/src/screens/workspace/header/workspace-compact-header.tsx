import { memo, useCallback, useMemo, type ReactNode } from "react";
import { useIsCompactFormFactor } from "@/constants/layout";
import { HostRefusalHeaderButton } from "@/hosts/host-refusal-sheet";
import type { WorkspaceCompactHeaderTabs } from "@/screens/workspace/adaptive-workspace-chrome";
import {
  CompactWorkspaceHeader,
  MobileWorkspaceTabSwitcher,
  WorkspaceWindowActions,
} from "@/screens/workspace/compact-workspace-header";
import { isOfficeApp } from "@/office-app";
import { OfficeNewChatButton } from "@/office-app/new-chat-button";
import { WorkspaceTabPresentationResolver } from "@/screens/workspace/workspace-tab-presentation";
import { WorkspaceHeaderMenuMobile } from "@/screens/workspace/workspace-header-menu";
import { usePanelStore } from "@/stores/panel-store";
import { useWorkspaceRef, useWorkspaceScreenModel } from "@/workspace/context";
import { useCanReopenClosedWorkspaceTab } from "@/workspace-tabs/close";
import type { WorkspaceHeaderFields } from "./header-fields";
import { useHeaderMenuActions, useHeaderProjectRow, useHeaderScripts } from "./use-header-bindings";

export interface WorkspaceCompactHeaderProps {
  /** `"full"` draws only the window actions, for layouts showing the full header. */
  headerVariant: "compact" | "full";
  isFocused: boolean;
  fields: WorkspaceHeaderFields;
  /** The presented pane's tabs, or `null` above a split, whose panes keep their tab rails. */
  paneTabs: WorkspaceCompactHeaderTabs | null;
  liveTerminalIds: readonly string[];
  createTerminalDisabled: boolean;
  explorerAction: ReactNode;
  inDesktopTitlebar: boolean;
  showWorkspaceSetup: boolean;
  onOpenSetupTab: () => void;
  onReloadAgent: (agentId: string) => Promise<void> | void;
}

/**
 * The compact header of the enclosing workspace. Its action slots can render in the window bar,
 * through a portal that drops the workspace providers: pass them everything they need.
 */
export const WorkspaceCompactHeader = memo(function WorkspaceCompactHeader({
  headerVariant,
  isFocused,
  fields,
  paneTabs,
  liveTerminalIds,
  createTerminalDisabled,
  explorerAction,
  inDesktopTitlebar,
  showWorkspaceSetup,
  onOpenSetupTab,
  onReloadAgent,
}: WorkspaceCompactHeaderProps) {
  const workspace = useWorkspaceRef();
  const { serverId } = workspace;
  const { commands, dialogs } = useWorkspaceScreenModel();
  const isCompact = useIsCompactFormFactor();
  const isFocusModeEnabled = usePanelStore((state) => state.desktop.focusModeEnabled);
  const toggleFocusMode = usePanelStore((state) => state.toggleFocusMode);
  const menuActions = useHeaderMenuActions({
    currentBranchName: fields.currentBranchName,
    showWorkspaceSetup,
    onOpenSetupTab,
  });
  const canReopenClosedTab = useCanReopenClosedWorkspaceTab(workspace.key);
  const scripts = useHeaderScripts(liveTerminalIds);
  const renderWindowActions = useCallback(
    (actions: ReactNode) => (
      <WorkspaceWindowActions isFocused={isFocused} isCompact={isCompact}>
        {actions}
      </WorkspaceWindowActions>
    ),
    [isFocused, isCompact],
  );

  const subtitle = useHeaderProjectRow(fields);
  const hostNotice = useMemo(() => <HostRefusalHeaderButton serverId={serverId} />, [serverId]);
  const tabSwitcher = useMemo(
    () =>
      // Deskby: một cuộc chat là một màn hình, nút đổi tab chỉ hiện khi thật sự có nhiều tab.
      paneTabs && (!isOfficeApp() || paneTabs.tabs.length > 1) ? (
        <MobileWorkspaceTabSwitcher
          paneId={paneTabs.actions.pane?.id}
          tabs={paneTabs.tabs}
          activeTabKey={paneTabs.activeTabKey}
          workspace={workspace}
          onSelectSwitcherTab={commands.tabs.reveal}
          createTerminalDisabled={createTerminalDisabled}
          onCreateDraftTab={commands.create.draft}
          onCreateTerminal={commands.create.terminal}
          onCopyResumeCommand={commands.copy.resumeCommand}
          onCopyAgentId={commands.copy.agentId}
          onCopyTerminalId={commands.copy.terminalId}
          onReloadAgent={onReloadAgent}
          onRenameTab={dialogs.openRenameTab}
          onCloseTab={commands.tabs.close}
          onCloseTabsAbove={paneTabs.actions.closeAbove}
          onCloseTabsBelow={paneTabs.actions.closeBelow}
          onCloseOtherTabs={paneTabs.actions.closeOthers}
        />
      ) : null,
    [paneTabs, workspace, commands, dialogs, createTerminalDisabled, onReloadAgent],
  );
  const openFiles = useCallback(
    () => commands.explorer.toggle({ isCompact }),
    [commands, isCompact],
  );
  const showCreateBrowserTab = commands.create.isBrowserSupported();
  const menu = useMemo(
    () => (
      <WorkspaceHeaderMenuMobile
        {...menuActions}
        pane={paneTabs?.actions.pane}
        onExitFocusMode={isFocusModeEnabled ? toggleFocusMode : undefined}
        workspace={workspace}
        scripts={scripts}
        showCreateBrowserTab={showCreateBrowserTab}
        createTerminalDisabled={createTerminalDisabled}
        canReopenClosedTab={canReopenClosedTab}
        onReopenClosedTab={commands.tabs.reopenClosed}
        onCreateTerminal={commands.create.terminal}
        onCreateBrowser={commands.create.browser}
        onOpenFiles={isOfficeApp() ? openFiles : undefined}
      />
    ),
    [
      menuActions,
      paneTabs?.actions.pane,
      isFocusModeEnabled,
      toggleFocusMode,
      workspace,
      scripts,
      showCreateBrowserTab,
      createTerminalDisabled,
      canReopenClosedTab,
      commands,
      openFiles,
    ],
  );

  const newChat = useMemo(() => <OfficeNewChatButton serverId={serverId} />, [serverId]);
  const activeTab = paneTabs?.tabs.find((tab) => tab.key === paneTabs.activeTabKey);
  const renderHeader = (chatTitle: string | null) => (
    <CompactWorkspaceHeader
      headerVariant={headerVariant}
      isLoading={fields.isLoading}
      title={chatTitle ?? fields.title}
      subtitle={subtitle}
      inDesktopTitlebar={inDesktopTitlebar}
      hostNotice={hostNotice}
      tabSwitcher={tabSwitcher}
      newChat={newChat}
      menu={menu}
      explorerAction={explorerAction}
      renderWindowActions={renderWindowActions}
    />
  );
  if (!isOfficeApp() || activeTab?.kind !== "agent") return renderHeader(null);
  return (
    <WorkspaceTabPresentationResolver tab={activeTab} workspace={workspace}>
      {({ label, titleState }) => renderHeader(titleState === "ready" ? label : null)}
    </WorkspaceTabPresentationResolver>
  );
});
