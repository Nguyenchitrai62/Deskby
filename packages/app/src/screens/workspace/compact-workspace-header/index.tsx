import { Fragment, type ReactNode } from "react";
import { CompactHeader } from "@/components/headers/compact-header";
import {
  useWindowLayout,
  resolveWorkspaceActionPlacement,
  resolveWorkspaceBarActions,
} from "@/window-layout";
import { IconButtonChromeProvider } from "@/components/ui/icon-button-chrome";
import { isOfficeApp } from "@/office-app";

export { MobileWorkspaceTabSwitcher } from "./tab-switcher";
export { WorkspaceWindowActions } from "./window-actions";

interface CompactWorkspaceHeaderProps {
  headerVariant: "compact" | "full";
  isLoading: boolean;
  title: string;
  /** A line under the title. */
  subtitle: ReactNode;
  inDesktopTitlebar: boolean;
  /** Leads the actions, for a problem with the host. */
  hostNotice: ReactNode;
  tabSwitcher: ReactNode;
  /** Deskby: opens a new chat, next to the menu. */
  newChat?: ReactNode;
  /** Workspace overflow menu. */
  menu: ReactNode;
  explorerAction: ReactNode;
  /** Places the actions in the window's vertical bar, where the window has one. */
  renderWindowActions: (actions: ReactNode) => ReactNode;
}

/** The compact header with the workspace's title and controls. */
export function CompactWorkspaceHeader({
  headerVariant,
  isLoading,
  title,
  subtitle,
  inDesktopTitlebar,
  hostNotice,
  tabSwitcher,
  newChat,
  menu,
  explorerAction,
  renderWindowActions,
}: CompactWorkspaceHeaderProps) {
  const actionsInBar = resolveWorkspaceActionPlacement(useWindowLayout()) === "vertical-bar";
  const symbols = {
    "tab-count": tabSwitcher,
    overflow: menu,
    explorer: explorerAction,
  };
  const actions = [
    <Fragment key="host-notice">{hostNotice}</Fragment>,
    ...resolveWorkspaceBarActions(headerVariant).map((symbol) => (
      <Fragment key={symbol}>{symbols[symbol]}</Fragment>
    )),
  ];
  const office = isOfficeApp();
  const officeActions = [
    <Fragment key="host-notice">{hostNotice}</Fragment>,
    <Fragment key="tab-count">{tabSwitcher}</Fragment>,
    <Fragment key="new-chat">{newChat}</Fragment>,
    <Fragment key="overflow">{menu}</Fragment>,
  ];
  const compactActions = office ? officeActions : actions;

  return (
    <IconButtonChromeProvider value="header-island">
      {headerVariant === "compact" ? (
        <CompactHeader
          navigation="menu"
          inDesktopTitlebar={inDesktopTitlebar}
          title={title}
          titleTestID="workspace-header-title"
          subtitle={office ? undefined : subtitle}
          loading={isLoading}
          actions={actionsInBar ? undefined : compactActions}
        />
      ) : null}
      {renderWindowActions(actions)}
    </IconButtonChromeProvider>
  );
}
