import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useDeskbyText } from "./text";
import { useThisComputerStore } from "./this-computer";

const ThemedSpinner = withUnistyles(LoadingSpinner);

/** Trong app máy tính, thay cho hướng dẫn cài: app đã có sẵn phần nền, chỉ cần chờ nó mở. */
export function StartingBackend() {
  const text = useDeskbyText();
  const failed = useThisComputerStore((state) => state.status === "failed");
  return (
    <View style={styles.box} testID="deskby-starting-backend">
      {failed ? null : <ThemedSpinner uniProps={mutedIconColorMapping} />}
      <Text style={styles.title}>{text(failed ? "backendFailed" : "backendStarting")}</Text>
      <Text style={styles.hint}>{text(failed ? "backendFailedHint" : "backendStartingHint")}</Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  box: {
    alignItems: "center",
    gap: theme.spacing[3],
    paddingVertical: theme.spacing[6],
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    textAlign: "center",
  },
}));
