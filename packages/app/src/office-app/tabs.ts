import { parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import { parsePluginSurfacePath } from "./surface-path";
import { officeText, type OfficeTextKey } from "./text";

export const OFFICE_PLUGIN_ID = "paseo-office";
/** Tab trỏ thẳng vào màn của plugin Office. */
export const OFFICE_TAB_SCREENS = {
  projects: "du-an",
  rooms: "office",
  schedule: "lich",
  news: "moi",
} as const;
export type OfficeTab = "chat" | keyof typeof OFFICE_TAB_SCREENS;

const SCREEN_TABS = ["projects", "rooms", "schedule", "news"] as const;

export interface OfficePlace {
  /** Tab đang sáng. */
  tab: OfficeTab | null;
  /** Màn đầu của tab, chưa vào một chat, một phòng hay một lịch. */
  root: boolean;
}

/** Chỗ đang đứng, hoặc null ở những màn không có thanh tab như cài đặt. */
export function resolveOfficePlace(pathname: string, hasScreenParams: boolean): OfficePlace | null {
  if (pathname === "/new") return { tab: "chat", root: true };
  if (parseHostWorkspaceRouteFromPathname(pathname)) return { tab: "chat", root: false };
  const surface = parsePluginSurfacePath(pathname);
  if (surface?.pluginId !== OFFICE_PLUGIN_ID) return null;
  const tab = SCREEN_TABS.find((id) => OFFICE_TAB_SCREENS[id] === surface.screenId);
  return tab ? { tab, root: !hasScreenParams } : { tab: null, root: false };
}

/** "Nguyễn Chí Trai" gọi là "Trai". */
export function givenName(name: string): string {
  return name.trim().split(/\s+/).at(-1) ?? "";
}

export function partOfDay(hour: number): "morning" | "noon" | "afternoon" | "evening" {
  if (hour >= 4 && hour < 11) return "morning";
  if (hour >= 11 && hour < 13) return "noon";
  if (hour >= 13 && hour < 18) return "afternoon";
  return "evening";
}

const SCREEN_TITLES: Record<string, OfficeTextKey> = {
  [OFFICE_TAB_SCREENS.rooms]: "rooms",
  [OFFICE_TAB_SCREENS.schedule]: "schedule",
  [OFFICE_TAB_SCREENS.projects]: "projects",
  [OFFICE_TAB_SCREENS.news]: "news",
};

/** Tên màn của Deskby khi máy chưa nối nên chưa tải được tiêu đề từ plugin. */
export function officeFallbackTitle(
  pluginId: string,
  screenId: string | undefined,
  language: string,
): string | null {
  if (pluginId !== OFFICE_PLUGIN_ID) return null;
  const key = screenId ? SCREEN_TITLES[screenId] : undefined;
  return key ? officeText(key, language) : "Deskby";
}
