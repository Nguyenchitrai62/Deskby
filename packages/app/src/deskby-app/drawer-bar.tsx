import Settings from "lucide-react-native/icons/settings";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { FloatingBarRow } from "@/components/ui/floating-bar";
import { FloatingButton } from "@/components/ui/floating-action-button";
import { FLOATING_CONTROL_SIZE, floatingChrome } from "@/components/ui/floating-control";
import { PressHighlight } from "@/components/ui/press-highlight";

/** Đáy danh sách chat: cài đặt, ô tìm, viết mới. */
export function DeskbyDrawerBar({
  settingsLabel,
  searchLabel,
  onSettings,
  onSearch,
  children,
}: {
  settingsLabel: string;
  searchLabel: string;
  onSettings: () => void;
  onSearch: () => void;
  /** Nút viết chat mới. */
  children: ReactNode;
}) {
  return (
    <FloatingBarRow>
      <FloatingButton
        icon={Settings}
        accessibilityLabel={settingsLabel}
        onPress={onSettings}
        testID="sidebar-settings"
      />
      <View style={styles.fill}>
        <PressHighlight
          accessibilityRole="search"
          accessibilityLabel={searchLabel}
          onPress={onSearch}
          style={styles.search}
          highlightStyle={styles.pressed}
          testID="sidebar-search"
        >
          <Text style={styles.text} numberOfLines={1}>
            {searchLabel}
          </Text>
        </PressHighlight>
      </View>
      {children}
    </FloatingBarRow>
  );
}

const styles = StyleSheet.create((theme) => ({
  fill: {
    flex: 1,
    minWidth: 0,
  },
  search: {
    ...floatingChrome(theme),
    height: FLOATING_CONTROL_SIZE,
    justifyContent: "center",
    paddingHorizontal: theme.spacing[4],
  },
  pressed: {
    backgroundColor: theme.colors.surface3,
  },
  text: {
    fontSize: theme.fontSize.content,
    color: theme.colors.foregroundMuted,
  },
}));
