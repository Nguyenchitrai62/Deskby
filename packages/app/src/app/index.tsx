import React from "react";
import { Redirect } from "expo-router";
import { useRouteLocationSelector } from "@/navigation/route-location";
import { StartupSplashScreen } from "@/screens/startup-splash-screen";
import { useEarliestOnlineHostServerId, useHostRuntimeBootstrapState } from "@/app/_layout";
import {
  resolveStartupRoute,
  resolveWorkspaceSelectionStatus,
} from "@/navigation/host-runtime-bootstrap";
import { useHostRegistryStatus, useHosts } from "@/runtime/host-runtime";
import { useHasHydratedWorkspaces, useWorkspaceExists } from "@/stores/session-store-hooks";
import {
  useIsLastWorkspaceSelectionHydrated,
  useLastWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { useOpensOfficeHome } from "@/office-app/use-opens-home";
import { shouldUseDesktopDaemon } from "@/desktop/daemon/desktop-daemon";

const isDesktop = shouldUseDesktopDaemon();

export default function Index() {
  const pathname = useRouteLocationSelector((location) => location.pathname);
  const bootstrapState = useHostRuntimeBootstrapState();
  const anyOnlineHostServerId = useEarliestOnlineHostServerId();
  const hosts = useHosts();
  const hostRegistryStatus = useHostRegistryStatus();
  const lastWorkspace = useLastWorkspaceSelection();
  const opensHome = useOpensOfficeHome();
  const workspaceSelection = opensHome ? null : lastWorkspace;
  const isWorkspaceSelectionLoaded = useIsLastWorkspaceSelectionHydrated();
  const workspaceSelectionServerId = workspaceSelection?.serverId ?? null;
  const workspaceSelectionWorkspaceId = workspaceSelection?.workspaceId ?? null;
  const hasHydratedWorkspaceSelectionHost = useHasHydratedWorkspaces(workspaceSelectionServerId);
  const workspaceSelectionExists = useWorkspaceExists(
    workspaceSelectionServerId,
    workspaceSelectionWorkspaceId,
  );

  const startupRoute = resolveStartupRoute({
    route: { kind: "index", pathname },
    startupBlocker: bootstrapState.startupBlocker,
    hostRegistryStatus,
    hosts,
    anyOnlineHostServerId,
    workspaceSelection,
    workspaceSelectionStatus: resolveWorkspaceSelectionStatus({
      hasHydratedWorkspaces: hasHydratedWorkspaceSelectionHost,
      workspaceExists: workspaceSelectionExists,
    }),
    isWorkspaceSelectionLoaded,
    isWaitingForHost: bootstrapState.isWaitingForHost,
    isWaitingForSetup: bootstrapState.isWaitingForSetup,
  });

  const splash = <StartupSplashScreen bootstrapState={isDesktop ? bootstrapState : undefined} />;
  // Đi thẳng tới màn chính, khỏi ghé /h/<máy> vốn để mở lại chat cũ.
  const homeServerId = opensHome ? (anyOnlineHostServerId ?? hosts[0]?.serverId) : undefined;
  const homeHref = homeServerId ? buildNewWorkspaceRoute({ serverId: homeServerId }) : null;
  if (startupRoute.kind === "redirect") {
    // The loading screen stays up until the target route paints; a redirect alone renders nothing.
    return (
      <>
        {splash}
        <Redirect href={homeHref ?? startupRoute.href} />
      </>
    );
  }

  return splash;
}
