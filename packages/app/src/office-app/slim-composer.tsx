import { useCallback, useEffect, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { isWeb } from "@/constants/platform";
import { isOfficeApp } from "./index";

interface Editor {
  focus(): void;
  blur(): void;
  isFocused(): boolean;
}

/** Chờ ô gõ thật có chỗ trên màn rồi mới lấy con trỏ. */
const LAYOUT_MS = 50;
/** Đủ để ô gõ mới thế chỗ ô vừa gửi. */
const SWAP_MS = 150;
/** Đủ để bàn phím hiện lên trên máy chậm. */
const SETTLE_MS = 1200;

/**
 * Chưa gõ gì thì ô nhập chỉ là một dòng: dấu cộng, chỗ gõ, micro, gửi. Lúc đó ô gõ thật ẩn hẳn, chỗ gõ chỉ
 * là một nút. Android bỏ rơi con trỏ nếu ô gõ đổi chỗ đúng lúc đang nhận nó, nên phải mở rộng xong mới gõ.
 */
export function useSlimComposer({
  blockedBy,
  focused,
  hasText,
  attachmentCount,
  editor,
  onLostFocus,
  label,
}: {
  /** Có điều nào đúng thì luôn vẽ ô nhập đầy đủ. */
  blockedBy: readonly (boolean | undefined)[];
  focused: boolean;
  hasText: boolean;
  attachmentCount: number;
  editor: RefObject<Editor | null>;
  /** Ô gõ không còn con trỏ mà chưa kịp báo. */
  onLostFocus: () => void;
  label: string;
}) {
  const [opening, setOpening] = useState(false);
  const empty = !hasText && attachmentCount === 0;
  const slim = isOfficeApp() && !blockedBy.some(Boolean) && empty && !focused && !opening;

  const open = useCallback(() => setOpening(true), []);
  useEffect(() => {
    if (!opening) return;
    const focus = setTimeout(() => editor.current?.focus(), LAYOUT_MS);
    // Lấy con trỏ không được thì thu về, bấm lại là xong.
    const settle = setTimeout(() => setOpening(false), 1000);
    return () => {
      clearTimeout(focus);
      clearTimeout(settle);
    };
  }, [editor, opening]);

  // Đóng bàn phím bằng nút quay lại thì Android vẫn giữ con trỏ trong ô; bỏ ra để ô thu gọn lại.
  // Gửi xong thì ô gõ được thay bằng ô mới, ô cũ mất đi mà không báo đã thôi gõ, nên phải tự hỏi lại.
  useEffect(() => {
    if (isWeb || !focused || !empty || !isOfficeApp()) return;
    const check = () => {
      if (!editor.current?.isFocused()) onLostFocus();
    };
    const release = () => {
      editor.current?.blur();
      check();
    };
    const hidden = Keyboard.addListener("keyboardDidHide", release);
    const swapped = setTimeout(check, SWAP_MS);
    // Gửi khi bàn phím đã đóng sẵn thì không có lần đóng nào nữa để chờ.
    const sent = setTimeout(() => {
      if (!Keyboard.isVisible()) release();
    }, SETTLE_MS);
    return () => {
      hidden.remove();
      clearTimeout(swapped);
      clearTimeout(sent);
    };
  }, [editor, empty, focused, onLostFocus]);

  const cover = slim ? <SlimPlaceholder label={label} onPress={open} /> : null;
  return { ...(slim ? slimStyles() : fullStyles()), cover };
}

export function useSlimLabel(placeholder: string | undefined): string {
  const { t } = useTranslation();
  return placeholder ?? t("composer.placeholders.fallback");
}

/** Nút thay cho ô gõ khi đang thu gọn. */
function SlimPlaceholder({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressHighlight
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.placeholder}
      highlightStyle={styles.placeholderPressed}
      testID="composer-slim"
    >
      <Text style={styles.placeholderText} numberOfLines={1}>
        {label}
      </Text>
    </PressHighlight>
  );
}

const PADDING = 7;
const DISC = 36;

const styles = StyleSheet.create((theme) => ({
  wrapper: {
    gap: 0,
    borderRadius: DISC / 2 + PADDING,
    paddingTop: PADDING,
    paddingBottom: PADDING,
    paddingHorizontal: PADDING,
  },
  row: {
    minHeight: DISC,
    marginLeft: 0,
    marginRight: 0,
  },
  disc: {
    backgroundColor: theme.colors.surface2,
    marginRight: 0,
  },
  // Vẫn là đúng ô gõ đó, chỉ không chiếm chỗ, nên chữ nháp và lịch sử gõ còn nguyên.
  surface: {
    height: 0,
    opacity: 0,
    overflow: "hidden",
  },
  extras: {
    minWidth: 0,
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  hidden: {
    display: "none",
  },
  placeholder: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: PADDING + DISC + theme.spacing[1],
    right: PADDING + DISC * 2 + theme.spacing[3],
    paddingLeft: theme.spacing[2],
    justifyContent: "center",
    borderRadius: DISC / 2,
  },
  placeholderPressed: {
    opacity: 0.7,
  },
  placeholderText: {
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.content,
  },
}));

// Đọc lúc vẽ chứ không đọc lúc nạp file, kẻo lấy màu của bộ giao diện mặc định.
function slimStyles() {
  return {
    wrapper: styles.wrapper,
    row: styles.row,
    disc: styles.disc,
    surface: styles.surface,
    /** Nút chọn model và vòng ngữ cảnh. */
    extras: styles.hidden,
  };
}

function fullStyles() {
  return {
    wrapper: undefined,
    row: undefined,
    disc: undefined,
    surface: undefined,
    extras: styles.extras,
  };
}
