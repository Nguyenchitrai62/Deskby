import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import Download from "lucide-react-native/icons/download";
import Monitor from "lucide-react-native/icons/monitor";
import SquareTerminal from "lucide-react-native/icons/square-terminal";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "@/components/ui/external-link";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { isNative } from "@/constants/platform";
import { getAddHostCapabilities } from "@/hosts/add-host";
import { openExternalUrl } from "@/utils/open-external-url";
import { CommandBlock } from "./command-block";
import {
  DESKBY_INSTALL_METHODS as INSTALL_METHODS,
  deskbyInstallSteps as installSteps,
  type DeskbyInstallMethod as InstallMethod,
} from "@/office-app/install-steps";
import { useOfficeText } from "@/office-app/text";
import { deskbyLinks } from "@/office-app/version";
import type { InstallStep } from "./model";

function MonitorIcon({ color, size }: { color: string; size: number }) {
  return <Monitor color={color} size={size} />;
}

function TerminalIcon({ color, size }: { color: string; size: number }) {
  return <SquareTerminal color={color} size={size} />;
}

const METHOD_ICONS = { windows: MonitorIcon, source: TerminalIcon };
const METHOD_LABELS = { windows: "Windows", source: "Mac, Linux" };

/** How to get Deskby running on a computer: one tab per way to install it. */
export function InstallGuide() {
  const [selected, setSelected] = useState<InstallMethod>("windows");
  const options = useMemo(
    () =>
      INSTALL_METHODS.map((method) => ({
        value: method,
        label: METHOD_LABELS[method],
        icon: METHOD_ICONS[method],
        testID: `welcome-install-${method}`,
      })),
    [],
  );
  return (
    <View style={styles.guide}>
      <SegmentedControl
        options={options}
        value={selected}
        onValueChange={setSelected}
        fill="content"
        testID="welcome-install-methods"
      />
      <View style={styles.panels}>
        {INSTALL_METHODS.map((method, index) => (
          <InstallPanel key={method} method={method} index={index} active={method === selected} />
        ))}
      </View>
    </View>
  );
}

/**
 * Every panel stays laid out on top of the others, so the guide is as tall as its tallest tab and
 * nothing below it moves when the user switches.
 */
function InstallPanel({
  method,
  index,
  active,
}: {
  method: InstallMethod;
  index: number;
  active: boolean;
}) {
  const steps = installSteps(method, {
    canScan: getAddHostCapabilities().scan,
    onPhone: isNative,
  });
  return (
    <View
      style={[styles.panel(index), !active && styles.panelHidden]}
      testID={`welcome-install-steps-${method}`}
      aria-hidden={!active}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
    >
      {steps.map((step, stepIndex) => (
        <Step
          key={step.textKey}
          step={step}
          number={stepIndex + 1}
          testID={`welcome-install-${method}-${stepIndex + 1}`}
        />
      ))}
    </View>
  );
}

function Step({ step, number, testID }: { step: InstallStep; number: number; testID: string }) {
  const { t } = useTranslation();
  const { detail } = step;
  const officeText = useOfficeText();
  const label = step.mentionsKey ? t(step.mentionsKey) : undefined;
  let guide: string | undefined;
  if (detail?.kind === "guide") guide = detail.href;
  if (detail?.kind === "copy") guide = detail.guide;
  return (
    <View style={styles.step}>
      <Text style={styles.stepNumber}>{number}</Text>
      <View style={styles.stepBody}>
        <View style={styles.stepLine}>
          <Text style={styles.stepText}>
            {step.office ? officeText(step.office) : t(step.textKey, { label })}
          </Text>
          {guide ? (
            <ExternalLink
              href={guide}
              label={t("onboarding.install.docker.guide")}
              testID={`${testID}-guide`}
            />
          ) : null}
        </View>
        {detail?.kind === "copy" ? (
          <CommandBlock text={detail.text} copies={detail.copies} testID={testID} />
        ) : null}
        {detail?.kind === "download" ? <DownloadButton /> : null}
      </View>
    </View>
  );
}

function DownloadButton() {
  const { t } = useTranslation();
  const open = useCallback(() => {
    void openExternalUrl(deskbyLinks.releases);
  }, []);
  return (
    <Button
      variant="outline"
      leftIcon={Download}
      onPress={open}
      style={styles.download}
      accessibilityRole="link"
      testID="welcome-install-download"
    >
      {t("onboarding.install.desktop.download")}
    </Button>
  );
}

const styles = StyleSheet.create((theme) => ({
  guide: {
    gap: theme.spacing[6],
  },
  panels: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  // The panels are a row, each as wide as the guide, and each shifts back over the first one. A
  // negative margin would stack them too, but Yoga keeps its old width when the window resizes.
  panel: (index: number) => ({
    width: "100%",
    flexShrink: 0,
    left: `${index * -100}%`,
    gap: theme.spacing[4],
  }),
  panelHidden: {
    opacity: 0,
    pointerEvents: "none",
    // Takes the panel's buttons out of the tab order too.
    _web: { visibility: "hidden" },
  },
  step: {
    flexDirection: "row",
  },
  stepNumber: {
    width: theme.spacing[6],
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    lineHeight: theme.fontSize.base * 1.4,
  },
  stepBody: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing[2],
  },
  stepLine: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: theme.spacing[3],
  },
  stepText: {
    flex: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    lineHeight: theme.fontSize.base * 1.4,
  },
  download: {
    alignSelf: "flex-start",
  },
}));
