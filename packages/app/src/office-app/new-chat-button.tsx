import { useCallback } from "react";
import SquarePen from "lucide-react-native/icons/square-pen";
import { withUnistyles } from "react-native-unistyles";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import type { ShortcutKey } from "@/utils/format-shortcut";
import { useOfficeText } from "./text";
import { openOfficeHome } from "./navigate";

const NO_KEYS: ShortcutKey[] = [];
const ThemedPen = withUnistyles(SquarePen);

/** Viết chat mới, ở góc phải của mọi chat. */
export function OfficeNewChatButton({ serverId }: { serverId: string }) {
  const open = useCallback(() => openOfficeHome(serverId), [serverId]);
  const label = useOfficeText()("newChat");
  return (
    <HeaderToggleButton
      accessibilityRole="button"
      accessibilityLabel={label}
      tooltipLabel={label}
      tooltipKeys={NO_KEYS}
      tooltipSide="bottom"
      onPress={open}
      testID="office-new-chat"
    >
      <ThemedPen size={20} uniProps={mutedIconColorMapping} />
    </HeaderToggleButton>
  );
}
