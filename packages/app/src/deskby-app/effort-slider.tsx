import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import type { SheetKeyboard } from "@/components/adaptive-modal-sheet";
import { PressHighlight } from "@/components/ui/press-highlight";
import { SteppedSlider } from "@/components/ui/stepped-slider";

interface Choice {
  value: string;
  label: string;
}

interface Caption {
  label: string;
  onPress: () => void;
}

const ThemedChevron = withUnistyles(ChevronRight, (theme) => ({
  color: theme.colors.foregroundMuted,
}));

/** Mức suy nghĩ dạng thanh trượt: tên mức đang chọn ở trên, kéo hoặc bấm vào chấm để đổi. */
function EffortSlider({
  title,
  caption,
  choices,
  value,
  onChange,
  disabled,
}: {
  title: string;
  /** Tên model, bấm vào thì đổi model; không có thì hiện tên của mục. */
  caption: Caption | undefined;
  choices: readonly Choice[];
  value: string | null;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const shown = choices.find((choice) => choice.value === (preview ?? value)) ?? choices[0];
  const options = useMemo(
    () => choices.map((choice) => ({ ...choice, testID: `effort-slider-${choice.value}` })),
    [choices],
  );
  return (
    <View style={styles.panel} testID="effort-slider">
      <Text style={styles.value}>{shown?.label}</Text>
      {caption ? (
        <PressHighlight
          style={styles.caption}
          highlightStyle={styles.captionPressed}
          onPress={caption.onPress}
          accessibilityRole="button"
          accessibilityLabel={caption.label}
          testID="effort-slider-model"
        >
          <Text style={styles.title} numberOfLines={1}>
            {caption.label}
          </Text>
          <ThemedChevron size={14} />
        </PressHighlight>
      ) : (
        <Text style={styles.title}>{title}</Text>
      )}
      <SteppedSlider
        options={options}
        value={value}
        onValueChange={onChange}
        onPreviewChange={setPreview}
        showEndpoints={false}
        disabled={disabled}
        accessibilityLabel={title}
        testID="effort-slider-track"
      />
    </View>
  );
}

/** Mức kế bên theo phím mũi tên; `null` khi đã ở đầu hoặc cuối. */
export function stepEffort(
  choices: readonly Choice[],
  value: string | null,
  key: string,
): string | null {
  const step = key === "ArrowLeft" || key === "ArrowDown" ? -1 : 1;
  const at = choices.findIndex((choice) => choice.value === value);
  return choices[at + step]?.value ?? null;
}

const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] as const;

/** Bảng thanh trượt và phím mũi tên của nó. `item` là null thì control giữ danh sách như thường. */
export function useEffortSlider({
  item,
  onChange,
  disabled,
}: {
  item: {
    title: string;
    choices: readonly Choice[];
    value: string | null;
    sliderCaption?: Caption;
  } | null;
  onChange: (value: string) => void;
  disabled: boolean;
}): { keyboard?: SheetKeyboard; panel?: ReactElement } {
  return useMemo(() => {
    if (!item) return {};
    const { title, choices, value, sliderCaption: caption } = item;
    return {
      keyboard: {
        keys: KEYS,
        onKeyDown: (event) => {
          if (!KEYS.some((key) => key === event.key)) return false;
          const next = disabled ? null : stepEffort(choices, value, event.key);
          if (next !== null) onChange(next);
          return true;
        },
      },
      panel: <EffortSlider {...{ title, caption, choices, value, onChange, disabled }} />,
    };
  }, [disabled, item, onChange]);
}

/** Gắn tên model vào thanh trượt. `openSignal` tăng một mỗi lần người dùng bấm vào tên đó. */
export function useModelCaption<T extends { type: string; slider?: boolean }>({
  items,
  label,
  close,
}: {
  items: T[];
  /** Tên model đang chọn; null khi không đổi được model. */
  label: string | null;
  /** Đóng thanh trượt. */
  close: () => void;
}): { items: T[]; openSignal: number } {
  const [openSignal, setOpenSignal] = useState(0);
  const onPress = useCallback(() => {
    close();
    setOpenSignal((count) => count + 1);
  }, [close]);
  const captioned = useMemo(
    () =>
      label === null
        ? items
        : items.map((item) =>
            item.slider ? { ...item, sliderCaption: { label, onPress } } : item,
          ),
    [items, label, onPress],
  );
  return { items: captioned, openSignal };
}

/** Mở bảng chọn mỗi khi `signal` tăng. */
export function useOpenSignal(signal: number, open: () => void): void {
  const seen = useRef(signal);
  useEffect(() => {
    if (seen.current === signal) return;
    seen.current = signal;
    open();
  }, [open, signal]);
}

const styles = StyleSheet.create((theme) => ({
  panel: {
    width: 264,
    paddingHorizontal: theme.spacing[3],
    paddingTop: theme.spacing[3],
    paddingBottom: theme.spacing[2],
    alignSelf: "center",
  },
  value: {
    textAlign: "center",
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.accentBright,
  },
  title: {
    textAlign: "center",
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
    flexShrink: 1,
  },
  caption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    maxWidth: "100%",
    gap: theme.spacing[0.5],
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[0.5],
    borderRadius: theme.borderRadius.md,
  },
  captionPressed: {
    backgroundColor: theme.colors.surface2,
  },
}));
