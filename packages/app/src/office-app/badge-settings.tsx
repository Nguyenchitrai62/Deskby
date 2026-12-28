import { useMemo } from "react";
import { SettingsCard, SettingsRow, SettingsSection } from "@/components/settings";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { type BadgeStyle, useOfficeBadgeStore } from "./badge-store";
import { isOfficeApp } from "./index";
import { useOfficeText } from "./text";

/** Tùy chọn hiện chấm đỏ hay chấm đỏ kèm số (99+) trên thanh tab của Deskby. */
export function OfficeBadgeSection() {
  const text = useOfficeText();
  const style = useOfficeBadgeStore((state) => state.style);
  const setStyle = useOfficeBadgeStore((state) => state.setStyle);
  const options = useMemo(
    () => [
      { value: "dot" as const satisfies BadgeStyle, label: text("badgeDot") },
      { value: "count" as const satisfies BadgeStyle, label: text("badgeCount") },
    ],
    [text],
  );
  if (!isOfficeApp()) return null;
  return (
    <SettingsSection title={text("badgeSection")} testID="office-badge-section">
      <SettingsCard>
        <SettingsRow label={text("badgeStyle")} hint={text("badgeStyleHint")}>
          <SegmentedControl
            options={options}
            value={style}
            onValueChange={setStyle}
            testID="office-badge-style"
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
