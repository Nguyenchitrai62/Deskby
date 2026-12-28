import { useGlobalSearchParams, usePathname } from "expo-router";
import Bell from "lucide-react-native/icons/bell";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import FolderClosed from "lucide-react-native/icons/folder-closed";
import MessageCircle from "lucide-react-native/icons/message-circle";
import UsersRound from "lucide-react-native/icons/users-round";
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import { BackHandler, Platform, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { foregroundIconColorMapping, mutedIconColorMapping } from "@/components/ui/icon-color";
import { PressHighlight } from "@/components/ui/press-highlight";
import { KeyboardShiftProvider } from "@/keyboard/shift";
import { WorkspaceSwitchDeck } from "@/mobile-panels/switch-cover";
import { pluginScreenParamsFromRoute } from "@/plugins/routes";
import { selectPresentedMobilePanel, usePanelStore } from "@/stores/panel-store";
import type { OfficeHome } from "./home-store";
import { openOfficeTab, openOfficeTabRoot, rememberOfficePlace } from "./navigate";
import { RedDot } from "./red-dot";
import { resolveOfficePlace, type OfficePlace, type OfficeTab } from "./tabs";
import { useOfficeText } from "./text";
import { useOfficeHome } from "./use-office-home";

const BAR_HEIGHT = 56;

const TABS = [
  { id: "chat", Icon: withUnistyles(MessageCircle) },
  { id: "projects", Icon: withUnistyles(FolderClosed) },
  { id: "rooms", Icon: withUnistyles(UsersRound) },
  { id: "schedule", Icon: withUnistyles(CalendarClock) },
  { id: "news", Icon: withUnistyles(Bell) },
] as const;

/**
 * Thanh tab dưới đáy của app Office trên điện thoại, có mặt cả khi đang trong một chat hay một phòng.
 * Bàn phím che lên thanh tab chứ không đẩy nó, nên ô nhập chỉ cần nâng thêm phần bàn phím cao hơn
 * thanh tab.
 */
export function OfficeTabLayout({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const params = useGlobalSearchParams<Record<string, string | string[]>>();
  const home = useOfficeHome();
  const insets = useSafeAreaInsets();
  const resolved = resolveOfficePlace(
    pathname,
    Object.keys(pluginScreenParamsFromRoute(params)).length > 0,
  );
  const place = enabled && home ? resolved : null;
  const serverId = home?.serverId ?? null;
  useEffect(() => {
    if (enabled && serverId) rememberOfficePlace(place, pathname, params, serverId);
  });
  useOfficeBack({ place, serverId });

  const hasBar = place !== null;
  const covered = place ? BAR_HEIGHT + insets.bottom : insets.bottom;
  const keyboardInsets = useMemo(() => ({ ...insets, bottom: covered }), [covered, insets]);
  const contentInsets = useMemo(
    () => (hasBar ? { ...insets, bottom: 0 } : insets),
    [hasBar, insets],
  );
  return (
    <View style={styles.fill}>
      <View style={styles.fill}>
        <SafeAreaInsetsContext.Provider value={keyboardInsets}>
          <KeyboardShiftProvider>
            <SafeAreaInsetsContext.Provider value={contentInsets}>
              <WorkspaceSwitchDeck>{children}</WorkspaceSwitchDeck>
            </SafeAreaInsetsContext.Provider>
          </KeyboardShiftProvider>
        </SafeAreaInsetsContext.Provider>
      </View>
      {place && home ? (
        <View style={[styles.bar, { paddingBottom: insets.bottom }]} testID="office-tabs">
          {TABS.map(({ id, Icon }) => (
            <TabButton
              key={id}
              id={id}
              Icon={Icon}
              place={place}
              serverId={home.serverId}
              count={badgeCount(id, place, home)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function badgeCount(id: OfficeTab, place: OfficePlace, home: OfficeHome): number {
  if (id === "projects") return 0;
  // Màn chính đã liệt kê sẵn các chat có gì mới.
  if (id === "chat") return place.tab === "chat" && place.root ? 0 : home.chats;
  return home[id];
}

function TabButton({
  id,
  Icon,
  place,
  serverId,
  count,
}: {
  id: OfficeTab;
  Icon: (typeof TABS)[number]["Icon"];
  place: OfficePlace;
  serverId: string;
  count: number;
}) {
  const text = useOfficeText();
  const label = text(id);
  const active = id === place.tab;
  const open = useCallback(() => openOfficeTab(id, place, serverId), [id, place, serverId]);
  const accessibilityState = useMemo(() => ({ selected: active }), [active]);
  return (
    <PressHighlight
      accessibilityRole="tab"
      accessibilityLabel={count > 0 ? `${label} (${count})` : label}
      accessibilityState={accessibilityState}
      onPress={open}
      style={styles.tab}
      highlightStyle={styles.tabPressed}
      testID={`office-tab-${id}`}
    >
      <View style={styles.pill}>
        {active ? <View style={styles.pillFill} /> : null}
        <View>
          <Icon size={23} uniProps={active ? foregroundIconColorMapping : mutedIconColorMapping} />
          {count > 0 ? <RedDot count={count} /> : null}
        </View>
      </View>
    </PressHighlight>
  );
}

/**
 * Nút quay lại của Android: trong một phòng, một lịch thì về danh sách; trong chat và ở màn đầu của tab
 * khác thì về màn chính. "Có gì mới" thì quay lại màn trước như thường.
 */
function useOfficeBack({
  place,
  serverId,
}: {
  place: OfficePlace | null;
  serverId: string | null;
}) {
  const tab = place?.tab ?? null;
  const root = place?.root ?? false;
  useEffect(() => {
    if (Platform.OS !== "android" || !serverId || !tab || (tab === "chat" && root)) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (selectPresentedMobilePanel(usePanelStore.getState()) !== "agent") return false;
      openOfficeTabRoot(root ? "chat" : tab, { tab, root }, serverId);
      return true;
    });
    return () => subscription.remove();
  }, [root, serverId, tab]);
}

const styles = StyleSheet.create((theme) => ({
  fill: {
    flex: 1,
    minHeight: 0,
  },
  bar: {
    flexDirection: "row",
    backgroundColor: theme.colors.surfacePage,
    paddingHorizontal: theme.spacing[2],
  },
  tab: {
    flex: 1,
    height: BAR_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  tabPressed: {
    opacity: 0.6,
  },
  pill: {
    width: 60,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  // Lớp nền riêng: đổi màu nền trên cùng một ô thì Android vẽ mất góc bo.
  pillFill: {
    ...StyleSheet.absoluteFill,
    borderRadius: 22,
    backgroundColor: theme.colors.surface2,
  },
}));
