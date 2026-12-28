import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { formatBadgeCount, useDeskbyBadgeStore } from "./badge-store";

/** Chấm đỏ (hoặc chấm đỏ kèm số 1–99 / 99+) ở góc biểu tượng khi có tin mới. */
export function RedDot({ count }: { count?: number }) {
  const style = useDeskbyBadgeStore((state) => state.style);
  const label = style === "count" && count !== undefined ? formatBadgeCount(count) : "";
  if (label) {
    return (
      <View pointerEvents="none" style={styles.pill} testID="deskby-red-badge">
        <Text style={styles.label} numberOfLines={1} allowFontScaling={false}>
          {label}
        </Text>
      </View>
    );
  }
  return <View pointerEvents="none" style={styles.dot} testID="deskby-red-dot" />;
}

const SIZE = 9;
const PILL = 18;

const styles = StyleSheet.create({
  dot: {
    position: "absolute",
    top: -2,
    right: -3,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    // Đỏ hẳn, không theo màu cảnh báo nhạt của giao diện tối.
    backgroundColor: "#e5484d",
  },
  pill: {
    position: "absolute",
    top: -6,
    right: -10,
    minWidth: PILL,
    height: PILL,
    paddingHorizontal: 4,
    borderRadius: PILL / 2,
    backgroundColor: "#e5484d",
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    color: "#ffffff",
    fontSize: 10,
    lineHeight: 12,
    fontWeight: "700",
    includeFontPadding: false,
  },
});
