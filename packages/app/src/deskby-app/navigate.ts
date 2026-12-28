import { router, type Href } from "expo-router";
import type { PluginScreenParams } from "@getpaseo/plugin/client";
import { buildPluginSurfaceRoute, pluginScreenParamsFromRoute } from "@/plugins/routes";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { usePanelStore } from "@/stores/panel-store";
import { buildNewWorkspaceRoute, parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import { DESKBY_PLUGIN_ID, DESKBY_TAB_SCREENS, type DeskbyPlace, type DeskbyTab } from "./tabs";

type RouteParams = Readonly<Record<string, string | string[] | undefined>>;

/** Chat, phòng, lịch đang mở dở ở mỗi tab, để qua tab khác rồi quay lại là đúng chỗ cũ. */
const openedIn: Partial<Record<DeskbyTab, () => void>> = {};

export function rememberDeskbyPlace(
  place: DeskbyPlace | null,
  pathname: string,
  params: RouteParams,
  serverId: string,
): void {
  if (!place?.tab) return;
  if (place.root) {
    delete openedIn[place.tab];
    return;
  }
  if (place.tab === "chat") {
    const workspace = parseHostWorkspaceRouteFromPathname(pathname);
    if (workspace) openedIn.chat = () => void navigateToWorkspace(workspace);
    return;
  }
  const screen = DESKBY_TAB_SCREENS[place.tab];
  const screenParams = pluginScreenParamsFromRoute(params);
  openedIn[place.tab] = () => router.push(deskbyScreenRoute(serverId, screen, screenParams));
}

/** Màn chính nằm dưới cùng, nên về đây là đóng hết các màn đã mở chồng lên. */
export function openDeskbyHome(serverId: string): void {
  usePanelStore.getState().showMobileAgent();
  router.dismissTo(buildNewWorkspaceRoute({ serverId }) as Href);
}

export function deskbyScreenRoute(
  serverId: string,
  screenId: string,
  params?: PluginScreenParams,
): Href {
  return buildPluginSurfaceRoute(
    serverId,
    DESKBY_PLUGIN_ID,
    { kind: "surface", id: screenId },
    params,
  );
}

/** Bấm tab khác thì tới chỗ đang mở dở của nó; bấm lại tab đang đứng thì về màn đầu của tab. */
export function openDeskbyTab(tab: DeskbyTab, place: DeskbyPlace, serverId: string): void {
  if (tab === place.tab && place.root) return;
  const resume = tab === place.tab ? undefined : openedIn[tab];
  if (resume) resume();
  else openDeskbyTabRoot(tab, place, serverId);
}

export function openDeskbyTabRoot(tab: DeskbyTab, place: DeskbyPlace, serverId: string): void {
  if (tab === "chat") {
    openDeskbyHome(serverId);
    return;
  }
  const route = deskbyScreenRoute(serverId, DESKBY_TAB_SCREENS[tab]);
  if (place.tab === "chat") router.push(route);
  else router.replace(route);
}
