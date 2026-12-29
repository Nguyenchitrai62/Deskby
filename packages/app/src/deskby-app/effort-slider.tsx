import { useMemo, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { SheetKeyboard } from "@/components/adaptive-modal-sheet";
import { SteppedSlider } from "@/components/ui/stepped-slider";

interface Choice {
  value: string;
  label: string;
}

/** Mức suy nghĩ dạng thanh trượt: tên mức đang chọn ở trên, kéo hoặc bấm vào chấm để đổi. */
function EffortSlider({
  title,
  choices,
  value,
  onChange,
  disabled,
}: {
  title: string;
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
      <Text style={styles.title}>{title}</Text>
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
  item: { title: string; choices: readonly Choice[]; value: string | null } | null;
  onChange: (value: string) => void;
  disabled: boolean;
}): { keyboard?: SheetKeyboard; panel?: ReactElement } {
  return useMemo(() => {
    if (!item) return {};
    const { title, choices, value } = item;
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
      panel: <EffortSlider {...{ title, choices, value, onChange, disabled }} />,
    };
  }, [disabled, item, onChange]);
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
    marginBottom: theme.spacing[1],
  },
}));
