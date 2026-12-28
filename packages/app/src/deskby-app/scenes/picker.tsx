import ImagePlus from "lucide-react-native/icons/image-plus";
import { useCallback, useMemo } from "react";
import { Image, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  SettingsCard,
  SettingsRow,
  SettingsRowChildren,
  SettingsSection,
} from "@/components/settings";
import { Button } from "@/components/ui/button";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PressHighlight } from "@/components/ui/press-highlight";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useAppSettings } from "@/hooks/use-settings";
import { useDeskbyLanguage, useDeskbyText } from "../text";
import { DRAWN_IDS, isPhotoId, isSceneId, SCENES, type DrawnId } from "./catalog";
import { SCENE_IMAGES } from "./images";
import { useSceneLook, type SceneClarity } from "./look-store";
import { usePhotoUri } from "./photo-store";
import { usePhotoChoice } from "./use-photo";

const ThemedImagePlus = withUnistyles(ImagePlus);
const ThemedSpinner = withUnistyles(LoadingSpinner);

/** Mục "Cảnh động" trong Cài đặt, nằm dưới các giao diện cơ bản: không chọn thì app vẫn là nền trơn. */
export function ScenePicker() {
  const text = useDeskbyText();
  const { settings, updateSettings } = useAppSettings();
  const sync = useSceneLook((state) => state.sync);
  const set = useSceneLook((state) => state.set);
  const pick = useCallback((theme: DrawnId) => void updateSettings({ theme }), [updateSettings]);
  const setSync = useCallback((next: boolean) => set({ sync: next }), [set]);
  const photo = usePhotoChoice();
  const photoShown = isPhotoId(settings.theme);
  return (
    <SettingsSection title={text("scenes")}>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={text("scenes")}>
        {DRAWN_IDS.map((id) => (
          <SceneTile key={id} id={id} selected={settings.theme === id} onPick={pick} />
        ))}
        <PhotoTile choice={photo} selected={photoShown} />
      </View>
      <SettingsCard>
        {photoShown ? <PhotoActions choice={photo} /> : null}
        {isSceneId(settings.theme) ? <SceneOptions /> : null}
        <SettingsRow label={text("sceneSync")} hint={text("sceneSyncHint")}>
          <Switch value={sync} onValueChange={setSync} accessibilityLabel={text("sceneSync")} />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}

/** Chỉ có nghĩa khi đang dùng một cảnh. */
function SceneOptions() {
  const text = useDeskbyText();
  const { motion, clarity, intro, set } = useSceneLook();
  const setMotion = useCallback((next: boolean) => set({ motion: next }), [set]);
  const setIntro = useCallback((next: boolean) => set({ intro: next }), [set]);
  const setClarity = useCallback((next: SceneClarity) => set({ clarity: next }), [set]);
  const levels = useMemo(
    () => [
      { value: "soft" as const, label: text("claritySoft") },
      { value: "normal" as const, label: text("clarityNormal") },
      { value: "clear" as const, label: text("clarityClear") },
    ],
    [text],
  );
  return (
    <SettingsRowChildren>
      <SettingsRow label={text("sceneMotion")} hint={text("sceneMotionHint")}>
        <Switch value={motion} onValueChange={setMotion} accessibilityLabel={text("sceneMotion")} />
      </SettingsRow>
      <SettingsRow label={text("sceneClarity")} hint={text("sceneClarityHint")}>
        <SegmentedControl options={levels} value={clarity} onValueChange={setClarity} />
      </SettingsRow>
      <SettingsRow label={text("sceneIntro")} hint={text("sceneIntroHint")}>
        <Switch value={intro} onValueChange={setIntro} accessibilityLabel={text("sceneIntro")} />
      </SettingsRow>
    </SettingsRowChildren>
  );
}

type PhotoChoice = ReturnType<typeof usePhotoChoice>;

function PhotoActions({ choice }: { choice: PhotoChoice }) {
  const text = useDeskbyText();
  const { pick, remove, busy } = choice;
  const change = useCallback(() => void pick(), [pick]);
  const drop = useCallback(() => void remove(), [remove]);
  return (
    <SettingsRow label={SCENES.photoDark[useDeskbyLanguage()]} hint={text("photoHint")}>
      <View style={styles.actions}>
        <Button size="sm" onPress={change} loading={busy} testID="photo-change">
          {text("photoChange")}
        </Button>
        <Button size="sm" variant="ghost" onPress={drop} disabled={busy} testID="photo-remove">
          {text("photoRemove")}
        </Button>
      </View>
    </SettingsRow>
  );
}

/** Chưa có ảnh thì bấm để chọn, có rồi thì bấm để dùng lại. */
function PhotoTile({ choice, selected }: { choice: PhotoChoice; selected: boolean }) {
  const compact = useIsCompactFormFactor();
  const label = SCENES.photoDark[useDeskbyLanguage()];
  const uri = usePhotoUri(true);
  const source = useMemo(() => (uri ? { uri } : null), [uri]);
  const state = useMemo(() => ({ checked: selected, busy: choice.busy }), [choice.busy, selected]);
  return (
    <View style={compact ? styles.cellCompact : styles.cellWide}>
      <PressHighlight
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={state}
        disabled={choice.busy}
        onPress={choice.apply}
        style={[styles.tile, !source && styles.tileEmpty, selected && styles.tileSelected]}
        testID="scene-photo"
      >
        <View style={styles.frame}>
          {source ? <Image source={source} style={styles.image} resizeMode="cover" /> : null}
          {choice.busy || !source ? <PhotoMark busy={choice.busy} /> : null}
        </View>
        <View style={source ? styles.caption : styles.captionEmpty}>
          <Text style={source ? styles.label : styles.labelEmpty} numberOfLines={1}>
            {label}
          </Text>
        </View>
      </PressHighlight>
    </View>
  );
}

function PhotoMark({ busy }: { busy: boolean }) {
  return (
    <View style={styles.mark}>
      {busy ? (
        <ThemedSpinner uniProps={mutedIconColorMapping} />
      ) : (
        <ThemedImagePlus size={26} uniProps={mutedIconColorMapping} />
      )}
    </View>
  );
}

function SceneTile({
  id,
  selected,
  onPick,
}: {
  id: DrawnId;
  selected: boolean;
  onPick: (id: DrawnId) => void;
}) {
  const compact = useIsCompactFormFactor();
  const label = SCENES[id][useDeskbyLanguage()];
  const choose = useCallback(() => onPick(id), [id, onPick]);
  const state = useMemo(() => ({ checked: selected }), [selected]);
  return (
    <View style={compact ? styles.cellCompact : styles.cellWide}>
      <PressHighlight
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={state}
        onPress={choose}
        style={[styles.tile, selected && styles.tileSelected]}
        testID={`scene-${id}`}
      >
        <View style={styles.frame}>
          <Image source={SCENE_IMAGES[id].wide} style={styles.image} resizeMode="cover" />
        </View>
        <View style={styles.caption}>
          <Text style={styles.label} numberOfLines={1}>
            {label}
          </Text>
        </View>
      </PressHighlight>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    margin: -theme.spacing[1.5],
    marginBottom: theme.spacing[2],
  },
  cellCompact: { width: "50%", padding: theme.spacing[1.5] },
  cellWide: { width: "33.3333%", padding: theme.spacing[1.5] },
  tile: {
    borderRadius: 18,
    borderWidth: theme.borderWidth[2],
    borderColor: "transparent",
    overflow: "hidden",
  },
  tileEmpty: {
    borderColor: theme.colors.border,
    borderStyle: "dashed",
    backgroundColor: theme.colors.surface1,
  },
  tileSelected: { borderColor: theme.colors.accent },
  frame: { width: "100%", aspectRatio: 16 / 10 },
  image: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
  caption: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1.5],
    backgroundColor: "rgba(10, 12, 24, 0.55)",
  },
  captionEmpty: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[3],
  },
  labelEmpty: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  mark: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: theme.spacing[6],
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { flexDirection: "row", gap: theme.spacing[2] },
  label: {
    color: "#ffffff",
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
}));
