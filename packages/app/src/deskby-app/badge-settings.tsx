import { useMemo } from "react";
import { SettingsCard, SettingsRow, SettingsSection } from "@/components/settings";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { type BadgeStyle, useDeskbyBadgeStore } from "./badge-store";
import { isDeskbyApp } from "./index";
import { useDeskbyText } from "./text";

/** Tùy chọn hiện chấm đỏ hay chấm đỏ kèm số (99+) trên thanh tab của Deskby. */
export function DeskbyBadgeSection() {
  const text = useDeskbyText();
  const style = useDeskbyBadgeStore((state) => state.style);
  const setStyle = useDeskbyBadgeStore((state) => state.setStyle);
  const options = useMemo(
    () => [
      { value: "dot" as const satisfies BadgeStyle, label: text("badgeDot") },
      { value: "count" as const satisfies BadgeStyle, label: text("badgeCount") },
    ],
    [text],
  );
  if (!isDeskbyApp()) return null;
  return (
    <SettingsSection title={text("badgeSection")} testID="deskby-badge-section">
      <SettingsCard>
        <SettingsRow label={text("badgeStyle")} hint={text("badgeStyleHint")}>
          <SegmentedControl
            options={options}
            value={style}
            onValueChange={setStyle}
            testID="deskby-badge-style"
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
