import { useCallback } from "react";
import SquarePen from "lucide-react-native/icons/square-pen";
import { withUnistyles } from "react-native-unistyles";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import type { ShortcutKey } from "@/utils/format-shortcut";
import { useDeskbyText } from "./text";
import { openDeskbyHome } from "./navigate";

const NO_KEYS: ShortcutKey[] = [];
const ThemedPen = withUnistyles(SquarePen);

/** Viết chat mới, ở góc phải của mọi chat. */
export function DeskbyNewChatButton({ serverId }: { serverId: string }) {
  const open = useCallback(() => openDeskbyHome(serverId), [serverId]);
  const label = useDeskbyText()("newChat");
  return (
    <HeaderToggleButton
      accessibilityRole="button"
      accessibilityLabel={label}
      tooltipLabel={label}
      tooltipKeys={NO_KEYS}
      tooltipSide="bottom"
      onPress={open}
      testID="deskby-new-chat"
    >
      <ThemedPen size={20} uniProps={mutedIconColorMapping} />
    </HeaderToggleButton>
  );
}
