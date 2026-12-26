import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

/** Chấm đỏ ở góc biểu tượng: có gì đó mới bên trong. */
export function RedDot() {
  return <View pointerEvents="none" style={styles.dot} testID="office-red-dot" />;
}

const SIZE = 9;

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
});
