import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, View, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import Check from "lucide-react-native/icons/check";
import Copy from "lucide-react-native/icons/copy";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { paneContentToolbarIconSize, ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { useIsCompactFormFactor } from "@/constants/layout";
import { supportsTouchHaptics } from "@/constants/touch-timing";
import { useToast } from "@/contexts/toast-api-context";
import type { Theme } from "@/styles/theme";

const successIconColorMapping = (theme: Theme) => ({
  color: theme.colors.statusSuccess,
});

const ThemedCopy = withUnistyles(Copy, mutedIconColorMapping);
const ThemedCheck = withUnistyles(Check, successIconColorMapping);

const COPIED_RESET_MS = 1500;

interface CopyIconButtonProps {
  /** Writes to the clipboard. Resolves false, or rejects, when nothing was written. */
  onCopy: () => Promise<boolean>;
  label: string;
  onFocus?: () => void;
  onBlur?: () => void;
  onCopiedChange?: (copied: boolean) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** A copy glyph that confirms in place with a highlighted check pill and toast, and reports failures. */
export function CopyIconButton({
  onCopy,
  label,
  onFocus,
  onBlur,
  onCopiedChange,
  style,
  testID,
}: CopyIconButtonProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const compact = useIsCompactFormFactor();
  const [copied, setCopied] = useState(false);
  const writing = useRef(false);
  const resetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetRef.current) clearTimeout(resetRef.current);
    },
    [],
  );

  const handlePress = useCallback(async () => {
    // A slow clipboard must not queue a second write behind the first.
    if (writing.current) return;
    writing.current = true;
    const written = await onCopy()
      .catch(() => false)
      .finally(() => {
        writing.current = false;
      });
    if (!written) {
      toast.error(t("common.errors.unableToCopy"));
      return;
    }
    if (supportsTouchHaptics) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    toast.copied();
    setCopied(true);
    onCopiedChange?.(true);
    if (resetRef.current) clearTimeout(resetRef.current);
    resetRef.current = setTimeout(() => {
      setCopied(false);
      onCopiedChange?.(false);
    }, COPIED_RESET_MS);
  }, [onCopiedChange, onCopy, t, toast]);

  const copiedText = t("message.actions.copied");
  const buttonStyle = useMemo(
    () => (copied ? [style, styles.copiedButton] : style),
    [copied, style],
  );
  const iconSize = paneContentToolbarIconSize(compact);

  return (
    <ToolbarButton
      compact={compact}
      label={copied ? copiedText : label}
      onPress={handlePress}
      onFocus={onFocus}
      onBlur={onBlur}
      style={buttonStyle}
      testID={testID}
    >
      {copied ? (
        <View style={styles.copiedPill}>
          <ThemedCheck size={iconSize} />
          <Text style={styles.copiedLabel} numberOfLines={1}>
            {copiedText}
          </Text>
        </View>
      ) : (
        <ThemedCopy size={iconSize} />
      )}
    </ToolbarButton>
  );
}

const styles = StyleSheet.create((theme) => ({
  copiedButton: {
    width: "auto",
  },
  copiedPill: {
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.statusSuccessTint,
  },
  copiedLabel: {
    color: theme.colors.statusSuccess,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.normal,
  },
}));
