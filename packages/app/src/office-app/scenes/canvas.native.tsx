import { Canvas, Fill, ImageShader, Shader, Skia, useImage } from "@shopify/react-native-skia";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import {
  Easing,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { SCENES, type SceneId } from "./catalog";
import {
  CALM_MS,
  FRAME_MS,
  sceneBase,
  STILL_TIME,
  ZOOM_MS,
  type SceneCanvasProps,
} from "./canvas.types";
import { SCENE_UNIFORMS, sceneShader } from "./effects";

/** Vẽ ở nửa kích thước rồi phóng lên: tranh vẽ tay không lộ, chip đồ hoạ nhẹ đi bốn lần. */
const DETAIL = 0.5;

const effects = new Map<string, ReturnType<typeof Skia.RuntimeEffect.Make>>();
function effectFor(id: SceneId, shape: "tall" | "wide") {
  const key = `${id}-${shape}`;
  if (!effects.has(key)) {
    effects.set(
      key,
      Skia.RuntimeEffect.Make(
        `uniform shader iImage;${SCENE_UNIFORMS}
vec3 pic(vec2 u) { return iImage.eval(u * iPic).rgb; }
${sceneShader(id, shape)}
half4 main(vec2 x) { return half4(half3(frame(x / iRes.y)), 1.0); }`,
      ),
    );
  }
  return effects.get(key) ?? null;
}

export function SceneCanvas({ id, source, shape, calm, zoom, animate }: SceneCanvasProps) {
  const image = useImage(source);
  const effect = effectFor(id, shape);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const time = useSharedValue(STILL_TIME);
  const pending = useSharedValue(0);
  const calmNow = useSharedValue(calm);
  const zoomNow = useSharedValue(zoom);

  const clock = useFrameCallback((frame) => {
    const waited = pending.value + (frame.timeSincePreviousFrame ?? 0);
    if (waited < FRAME_MS) {
      pending.value = waited;
      return;
    }
    pending.value = 0;
    time.value += waited / 1000;
  }, false);
  useEffect(() => {
    clock.setActive(animate);
    return () => clock.setActive(false);
  }, [animate, clock]);
  useEffect(() => {
    calmNow.value = withTiming(calm, { duration: CALM_MS });
  }, [calm, calmNow]);
  useEffect(() => {
    zoomNow.value = withTiming(1, { duration: ZOOM_MS, easing: Easing.out(Easing.cubic) });
  }, [zoomNow]);

  const base = useMemo(() => sceneBase(SCENES[id].base), [id]);
  const width = Math.round(size.width * DETAIL);
  const height = Math.round(size.height * DETAIL);
  const imageWidth = image?.width() ?? 1;
  const imageHeight = image?.height() ?? 1;
  const uniforms = useDerivedValue(
    () => ({
      iRes: [width, height],
      iPic: [imageWidth, imageHeight],
      iTime: time.value,
      iCalm: calmNow.value,
      iVeil: 1,
      iZoom: zoomNow.value,
      iBase: base,
    }),
    [base, height, imageHeight, imageWidth, width],
  );
  const canvasStyle = useMemo(
    () => ({
      width,
      height,
      transform: [{ scale: 1 / DETAIL }],
      transformOrigin: "top left" as const,
    }),
    [height, width],
  );
  const measure = useCallback((event: LayoutChangeEvent) => {
    const { width: w, height: h } = event.nativeEvent.layout;
    setSize({ width: w, height: h });
  }, []);

  return (
    <View style={styles.fill} onLayout={measure} pointerEvents="none">
      {image && effect && height > 0 ? (
        <Canvas style={canvasStyle}>
          <Fill>
            <Shader source={effect} uniforms={uniforms}>
              <ImageShader image={image} fit="none" tx="clamp" ty="clamp" />
            </Shader>
          </Fill>
        </Canvas>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, overflow: "hidden" },
});
