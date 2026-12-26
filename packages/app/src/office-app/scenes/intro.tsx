import { useEffect } from "react";
import { StyleSheet as Plain, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { StyleSheet } from "react-native-unistyles";
import { PaseoLogo } from "@/components/icons/paseo-logo";
import { givenName, partOfDay } from "../tabs";
import { useOfficeText } from "../text";
import { useOfficeHome } from "../use-office-home";

const ENTER_MS = 900;

/** Màn mở đầu: biểu tượng và lời chào hiện trên cảnh rồi tan đi. */
export function SceneIntro({ holdMs, leaveMs }: { holdMs: number; leaveMs: number }) {
  const text = useOfficeText();
  const name = givenName(useOfficeHome()?.name ?? "");
  const enter = useSharedValue(0);
  const leave = useSharedValue(0);
  useEffect(() => {
    enter.value = withTiming(1, { duration: ENTER_MS, easing: Easing.out(Easing.cubic) });
    leave.value = withDelay(holdMs, withTiming(1, { duration: leaveMs * 0.7 }));
  }, [enter, holdMs, leave, leaveMs]);
  const logo = useAnimatedStyle(() => ({
    opacity: enter.value * (1 - leave.value),
    transform: [{ scale: 0.82 + 0.18 * enter.value + 0.1 * leave.value }],
  }));
  const words = useAnimatedStyle(() => ({
    opacity: Math.max(0, enter.value * 1.6 - 0.6) * (1 - leave.value),
    transform: [{ translateY: (1 - enter.value) * 18 }],
  }));
  const hello = text(partOfDay(new Date().getHours()));
  return (
    <View style={Plain.absoluteFill} pointerEvents="none" testID="scene-intro">
      <View style={styles.center}>
        <Animated.View style={logo}>
          <PaseoLogo size={104} color="#ffffff" />
        </Animated.View>
        <Animated.View style={words}>
          <Text style={styles.words}>{name ? `${hello}, ${name}` : hello}</Text>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[6],
  },
  words: {
    color: "#ffffff",
    fontSize: 28,
    lineHeight: 38,
    textShadowColor: "rgba(0, 0, 0, 0.55)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 12,
  },
}));
