import Ellipsis from "lucide-react-native/icons/ellipsis";
import FolderKanban from "lucide-react-native/icons/folder-kanban";
import SettingsIcon from "lucide-react-native/icons/settings";
import { router, usePathname } from "expo-router";
import { useCallback, type ReactElement, type ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { sidebarMetrics } from "@/components/sidebar/sidebar-metrics";
import { SidebarHeaderRow, SidebarRowLabel } from "@/components/sidebar/sidebar-header-row";
import { useOpenNewWorkspace } from "@/components/sidebar/sidebar-nav-rows";
import { DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useFirstOnlineHost } from "@/components/welcome-screen/internal/use-first-online-host";
import { useShortcutKeys } from "@/keyboard";
import { builtinSidebarNavIcon, builtinSidebarNavShortcutAction } from "@/sidebar-nav";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { deskbyScreenRoute } from "./navigate";
import { parsePluginSurfacePath } from "./surface-path";
import { DESKBY_PLUGIN_ID, DESKBY_TAB_SCREENS } from "./tabs";
import { useDeskbyText } from "./text";

const NewIcon = builtinSidebarNavIcon("new-workspace");
const SearchIcon = builtinSidebarNavIcon("search");

/**
 * Menu có chữ ở đầu cột trái trên máy tính, đủ mục như thanh tab điện thoại.
 * `children`: Phòng, Lịch, Thông báo (phần phòng vẽ nên có sẵn số việc mới), rồi dòng "Thêm".
 */
export function DeskbySidebarMenu({
  onBeforeNavigate,
  children,
}: {
  onBeforeNavigate: () => void;
  children: ReactNode;
}): ReactElement {
  const text = useDeskbyText();
  const serverId = useFirstOnlineHost();
  const open = parsePluginSurfacePath(usePathname());
  const onProjects =
    open?.pluginId === DESKBY_PLUGIN_ID && open.screenId === DESKBY_TAB_SCREENS.projects;
  const setCommandCenterOpen = useKeyboardShortcutsStore((state) => state.setCommandCenterOpen);
  const newChat = useOpenNewWorkspace(onBeforeNavigate);
  const search = useCallback(() => setCommandCenterOpen(true), [setCommandCenterOpen]);
  const projects = useCallback(() => {
    if (!serverId) return;
    onBeforeNavigate();
    router.navigate(deskbyScreenRoute(serverId, DESKBY_TAB_SCREENS.projects));
  }, [onBeforeNavigate, serverId]);
  const newKeys = useShortcutKeys(builtinSidebarNavShortcutAction("new-workspace"));
  const searchKeys = useShortcutKeys(builtinSidebarNavShortcutAction("search"));
  return (
    <View style={styles.menu} testID="deskby-sidebar-menu">
      <SidebarHeaderRow
        variant="compact"
        icon={NewIcon}
        label={text("newChat")}
        onPress={newChat}
        shortcutKeys={newKeys}
        testID="sidebar-global-new-workspace"
      />
      <SidebarHeaderRow
        variant="compact"
        icon={SearchIcon}
        label={text("search")}
        onPress={search}
        shortcutKeys={searchKeys}
        testID="sidebar-search"
      />
      {serverId ? (
        <SidebarHeaderRow
          variant="compact"
          icon={FolderKanban}
          label={text("projects")}
          isActive={onProjects}
          onPress={projects}
          testID="deskby-sidebar-projects"
        />
      ) : null}
      {children}
    </View>
  );
}

/** Dòng "Thêm" mở các mục ít dùng: thêm dự án, máy, chat đã cất, plugin, trợ giúp. */
export function DeskbyMoreTrigger({ open }: { open: boolean }): ReactElement {
  const text = useDeskbyText();
  return (
    <DropdownMenuTrigger
      style={styles.more}
      testID="deskby-sidebar-more"
      accessibilityRole="button"
      accessibilityLabel={text("more")}
    >
      {({ hovered }) => (
        <View style={[styles.moreRow, (hovered || open) && styles.moreActive]}>
          <SidebarRowLabel
            icon={Ellipsis}
            iconSize="md"
            label={text("more")}
            isHighlighted={hovered || open}
          />
        </View>
      )}
    </DropdownMenuTrigger>
  );
}

/** Đáy cột trái: chỉ một dòng Cài đặt có chữ. Deskby không có tài khoản chung nên không để tên ở đây. */
export function DeskbySidebarSettings({ onPress }: { onPress: () => void }): ReactElement {
  const text = useDeskbyText();
  const keys = useShortcutKeys("paseo/settings.toggle");
  return (
    <SidebarHeaderRow
      variant="inline"
      icon={SettingsIcon}
      label={text("settings")}
      onPress={onPress}
      shortcutKeys={keys}
      testID="sidebar-settings"
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  menu: {
    paddingBottom: theme.spacing[2],
  },
  // Cùng lề và chiều cao với các dòng của SidebarHeaderRow kiểu "compact".
  more: {
    paddingHorizontal: theme.spacing[2],
  },
  moreRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    minHeight: sidebarMetrics(theme.fontSize.base).compactHeight,
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
  },
  moreActive: {
    backgroundColor: theme.colors.surfaceSidebarHover,
  },
}));
