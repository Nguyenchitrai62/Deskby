import { router, type Href } from "expo-router";
import type { PluginScreenParams } from "@getpaseo/plugin/client";
import { buildPluginSurfaceRoute, pluginScreenParamsFromRoute } from "@/plugins/routes";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { usePanelStore } from "@/stores/panel-store";
import { buildNewWorkspaceRoute, parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import { OFFICE_PLUGIN_ID, OFFICE_TAB_SCREENS, type OfficePlace, type OfficeTab } from "./tabs";

type RouteParams = Readonly<Record<string, string | string[] | undefined>>;

/** Chat, phòng, lịch đang mở dở ở mỗi tab, để qua tab khác rồi quay lại là đúng chỗ cũ. */
const openedIn: Partial<Record<OfficeTab, () => void>> = {};

export function rememberOfficePlace(
  place: OfficePlace | null,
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
  const screen = OFFICE_TAB_SCREENS[place.tab];
  const screenParams = pluginScreenParamsFromRoute(params);
  openedIn[place.tab] = () => router.push(officeScreenRoute(serverId, screen, screenParams));
}

/** Màn chính nằm dưới cùng, nên về đây là đóng hết các màn đã mở chồng lên. */
export function openOfficeHome(serverId: string): void {
  usePanelStore.getState().showMobileAgent();
  router.dismissTo(buildNewWorkspaceRoute({ serverId }) as Href);
}

function officeScreenRoute(serverId: string, screenId: string, params?: PluginScreenParams): Href {
  return buildPluginSurfaceRoute(
    serverId,
    OFFICE_PLUGIN_ID,
    { kind: "surface", id: screenId },
    params,
  );
}

/** Bấm tab khác thì tới chỗ đang mở dở của nó; bấm lại tab đang đứng thì về màn đầu của tab. */
export function openOfficeTab(tab: OfficeTab, place: OfficePlace, serverId: string): void {
  if (tab === place.tab && place.root) return;
  const resume = tab === place.tab ? undefined : openedIn[tab];
  if (resume) resume();
  else openOfficeTabRoot(tab, place, serverId);
}

export function openOfficeTabRoot(tab: OfficeTab, place: OfficePlace, serverId: string): void {
  if (tab === "chat") {
    openOfficeHome(serverId);
    return;
  }
  const route = officeScreenRoute(serverId, OFFICE_TAB_SCREENS[tab]);
  if (place.tab === "chat") router.push(route);
  else router.replace(route);
}

export function openOfficeNews(serverId: string): void {
  router.push(officeScreenRoute(serverId, "moi"));
}
