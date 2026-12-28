import { useGlobalSearchParams, usePathname } from "expo-router";
import { DefaultTheme, ThemeProvider } from "expo-router/react-navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AccessibilityInfo, AppState, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { withUnistyles } from "react-native-unistyles";
import { pluginScreenParamsFromRoute } from "@/plugins/routes";
import { useViewportSnapshot } from "@/shell-layout/viewport-context";
import { setSceneShown } from "../index";
import { isPhotoId, type SceneId } from "./catalog";
import { sceneCalm } from "./calm";
import { SceneCanvas } from "./canvas";
import { SCENE_IMAGES } from "./images";
import { SceneIntro } from "./intro";
import { useSceneLook } from "./look-store";
import { usePhotoUri } from "./photo-store";

const INTRO_MS = 1500;
const REVEAL_MS = 700;
const INTRO_ZOOM = 1.16;

/** Bộ điều hướng tự tô nền xám dưới mỗi màn; bỏ đi, mỗi màn đã có nền của mình. */
const SEE_THROUGH = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: "transparent" },
};

let introPlayed = false;

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => subscription.remove();
  }, []);
  return reduce;
}

function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setActive(state !== "background"),
    );
    return () => subscription.remove();
  }, []);
  return active;
}

/** null khi nền phẳng, hoặc khi ảnh của người dùng chưa đọc xong hay không còn: lúc đó chỉ còn màu nền. */
function useSceneSource(scene: SceneId | null, shape: "tall" | "wide"): number | string | null {
  const photo = usePhotoUri(scene !== null && isPhotoId(scene));
  if (!scene) return null;
  return isPhotoId(scene) ? photo : SCENE_IMAGES[scene][shape];
}

/**
 * Cảnh nền nằm dưới toàn bộ app. Bộ giao diện nền phẳng thì không vẽ gì. Lần đầu mở app, cảnh hiện một
 * mình cùng lời chào rồi giao diện mới hiện lên.
 */
function SceneBackgroundBase({ scene, children }: { scene: SceneId | null; children?: ReactNode }) {
  setSceneShown(scene !== null);
  const { motion, clarity, intro } = useSceneLook();
  const { width, height } = useViewportSnapshot();
  const shape = width > height ? "wide" : "tall";
  const source = useSceneSource(scene, shape);
  const pathname = usePathname();
  const params = useGlobalSearchParams<Record<string, string | string[]>>();
  const reduceMotion = useReduceMotion();
  const active = useAppActive();
  const [playing, setPlaying] = useState(() => !introPlayed && intro && scene !== null);
  const shown = useSharedValue(playing ? 0 : 1);

  useEffect(() => {
    introPlayed = true;
    if (!playing) return;
    shown.value = withDelay(
      INTRO_MS,
      withTiming(1, { duration: REVEAL_MS, easing: Easing.out(Easing.quad) }),
    );
    const timer = setTimeout(() => setPlaying(false), INTRO_MS + REVEAL_MS);
    return () => clearTimeout(timer);
  }, [playing, shown]);

  const content = useAnimatedStyle(() => ({ opacity: shown.value }));
  const contentStyle = useMemo(() => [styles.fill, content], [content]);
  const calm = playing
    ? 0
    : sceneCalm(pathname, Object.keys(pluginScreenParamsFromRoute(params)).length > 0, clarity);

  return (
    <View style={styles.fill}>
      {scene && source !== null ? (
        <SceneCanvas
          id={scene}
          source={source}
          shape={shape}
          calm={calm}
          zoom={playing ? INTRO_ZOOM : 1}
          animate={motion && active && !reduceMotion}
        />
      ) : null}
      <ThemeProvider value={SEE_THROUGH}>
        <Animated.View style={contentStyle}>{children}</Animated.View>
      </ThemeProvider>
      {playing ? <SceneIntro holdMs={INTRO_MS} leaveMs={REVEAL_MS} /> : null}
    </View>
  );
}

export const SceneBackground = withUnistyles(SceneBackgroundBase, (theme) => ({
  scene: theme.scene,
}));

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
