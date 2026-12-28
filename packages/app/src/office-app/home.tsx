import Search from "lucide-react-native/icons/search";
import { useCallback, useState } from "react";
import { Text, View, type LayoutChangeEvent } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { PaseoLogo } from "@/components/icons/paseo-logo";
import { foregroundIconColorMapping, mutedIconColorMapping } from "@/components/ui/icon-color";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import type { ShortcutKey } from "@/utils/format-shortcut";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import type { RecentChat } from "./home-store";
import { givenName, partOfDay } from "./tabs";
import { useOfficeText } from "./text";
import { useOfficeHome } from "./use-office-home";

const NO_KEYS: ShortcutKey[] = [];
/** Thấp hơn mức này (bàn phím đang mở) thì chỉ còn lời chào. */
const ROOM_FOR_RECENT = 300;

const ThemedSearch = withUnistyles(Search);
const ThemedSpinner = withUnistyles(LoadingSpinner);

/** Nút tìm ở góc trên, dùng chung cho màn gốc của mọi tab (chuông thông báo nằm sẵn ở thanh đáy). */
export function OfficeHomeActions() {
  const setCommandCenterOpen = useKeyboardShortcutsStore((state) => state.setCommandCenterOpen);
  const search = useCallback(() => setCommandCenterOpen(true), [setCommandCenterOpen]);
  const text = useOfficeText();
  const searchLabel = text("search");
  return (
    <HeaderToggleButton
      accessibilityLabel={searchLabel}
      tooltipLabel={searchLabel}
      tooltipKeys={NO_KEYS}
      tooltipSide="bottom"
      onPress={search}
      testID="office-search"
    >
      <ThemedSearch size={20} uniProps={foregroundIconColorMapping} />
    </HeaderToggleButton>
  );
}

/** Giữa màn chính: lời chào, rồi vài chat đáng mở lại nhất. */
export function OfficeGreeting() {
  const home = useOfficeHome();
  const [height, setHeight] = useState(0);
  const measure = useCallback(
    (event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height),
    [],
  );
  const text = useOfficeText();
  const hello = text(partOfDay(new Date().getHours()));
  const called = givenName(home?.name ?? "");
  const recent = home && height >= ROOM_FOR_RECENT ? home.recent : [];
  return (
    <View style={styles.space} onLayout={measure} pointerEvents="box-none">
      <PaseoLogo size={52} />
      <Text style={styles.greeting}>{called ? `${hello}, ${called}` : hello}</Text>
      {home && recent.length > 0 ? (
        <View style={styles.recent} testID="office-recent">
          {recent.map((chat) => (
            <RecentRow key={chat.agentId} chat={chat} serverId={home.serverId} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function RecentRow({ chat, serverId }: { chat: RecentChat; serverId: string }) {
  const open = useCallback(
    () => navigateToAgent({ serverId, agentId: chat.agentId }),
    [chat.agentId, serverId],
  );
  const text = useOfficeText();
  const label = chat.state === "idle" ? "" : text(chat.state);
  return (
    <PressHighlight
      accessibilityRole="button"
      accessibilityLabel={label ? `${chat.title}, ${label}` : chat.title}
      onPress={open}
      style={styles.row}
      highlightStyle={styles.rowPressed}
    >
      <Text style={styles.rowTitle} numberOfLines={1}>
        {chat.title}
      </Text>
      {chat.state === "running" ? <ThemedSpinner uniProps={mutedIconColorMapping} /> : null}
      {label && chat.state !== "running" ? (
        <Text style={[styles.rowState, chat.state === "asking" && styles.rowAsking]}>{label}</Text>
      ) : null}
    </PressHighlight>
  );
}

const styles = StyleSheet.create((theme) => ({
  space: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[4],
    paddingHorizontal: theme.spacing[4],
  },
  greeting: {
    fontSize: 27,
    lineHeight: 36,
    color: theme.colors.foreground,
    textAlign: "center",
  },
  recent: {
    alignSelf: "stretch",
    marginTop: theme.spacing[2],
    gap: theme.spacing[2],
  },
  row: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
    borderRadius: 23,
    backgroundColor: theme.colors.surface1,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface2,
  },
  rowTitle: {
    flex: 1,
    fontSize: theme.fontSize.base,
    color: theme.colors.foreground,
  },
  rowState: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.statusSuccess,
  },
  rowAsking: {
    color: theme.colors.statusWarning,
  },
}));
