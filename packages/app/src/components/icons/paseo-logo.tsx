import Svg, { Path } from "react-native-svg";
import { withUnistyles } from "react-native-unistyles";
import type { Theme } from "@/styles/theme";

const foregroundColorMapping = (theme: Theme) => ({
  color: theme.colors.foreground,
});

export interface PaseoLogoProps {
  size?: number;
  color?: string;
  /** Crops the canvas to the drawn mark, so `size` is what the eye sees and margins are real. */
  cropped?: boolean;
}

export interface PaseoLockupProps {
  height?: number;
  color?: string;
}

// Deskby: chữ D là bong bóng chat, giữa có ngôi sao là agent. Cùng hình với scripts/office-brand.py.
const BUBBLE_PATH = "M180 589V128H342A202 202 0 0 1 342 532H245Z";
const SPARK_PATH =
  "M350 230C358 302 378 322 450 330C378 338 358 358 350 430C342 358 322 338 250 330C322 322 342 302 350 230Z";

// Hình và chữ "Deskby" vẽ bằng nét, khung 540×144.
export const PASEO_LOCKUP_WIDTH = 540;
export const PASEO_LOCKUP_HEIGHT = 144;
export const PASEO_LOCKUP_STROKE_WIDTH = 12.49;
const LOCKUP_BUBBLE_PATH = "M26 132V18H66A50 50 0 0 1 66 118H42Z";
const LOCKUP_SPARK_PATH =
  "M68 43C70 61 75 66 93 68C75 70 70 75 68 93C66 75 61 70 43 68C61 66 66 61 68 43Z";
const WORD_PATH =
  "M140 36V112H160A38 38 0 0 0 160 36ZM218 89H264A23 23 0 1 0 257 105.5M318 73C312 63 286 63 286 77C286 92 320 86 320 100C320 116 290 115 283 104M342 36V112M374 66L342 94M353 85L376 112M398 36V112M398 89A23 23 0 1 1 444 89A23 23 0 1 1 398 89M464 66L484 110M504 66L480 124C477 131 472 134 464 133";

const PASEO_MARK_VIEW_BOX = "0 0 700 700";
// The square around the stroked mark, round caps included.
const PASEO_MARK_INK_VIEW_BOX = "86.4 86.4 527.4 527.4";

function PaseoLogoMark({ size = 64, color, cropped = false }: PaseoLogoProps) {
  const viewBox = cropped ? PASEO_MARK_INK_VIEW_BOX : PASEO_MARK_VIEW_BOX;
  return (
    <Svg width={size} height={size} viewBox={viewBox} fill="none">
      <Path
        d={BUBBLE_PATH}
        stroke={color ?? "currentColor"}
        strokeWidth={50}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d={SPARK_PATH} fill={color ?? "currentColor"} />
    </Svg>
  );
}

function PaseoLockupMark({ height = 22, color }: PaseoLockupProps) {
  const strokeColor = color ?? "currentColor";
  const width = (PASEO_LOCKUP_WIDTH * height) / PASEO_LOCKUP_HEIGHT;
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${PASEO_LOCKUP_WIDTH} ${PASEO_LOCKUP_HEIGHT}`}
      fill="none"
    >
      <Path
        d={LOCKUP_BUBBLE_PATH}
        stroke={strokeColor}
        strokeWidth={PASEO_LOCKUP_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d={WORD_PATH}
        transform="translate(22 0)"
        stroke={strokeColor}
        strokeWidth={PASEO_LOCKUP_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d={LOCKUP_SPARK_PATH} fill={strokeColor} />
    </Svg>
  );
}

const ThemedPaseoLogo = withUnistyles(PaseoLogoMark, foregroundColorMapping);

const ThemedPaseoLockup = withUnistyles(PaseoLockupMark, foregroundColorMapping);

export function PaseoLogo({ size = 64, color, cropped }: PaseoLogoProps) {
  if (color !== undefined) {
    return <PaseoLogoMark size={size} color={color} cropped={cropped} />;
  }
  return <ThemedPaseoLogo size={size} cropped={cropped} />;
}

export function PaseoLockup({ height = 22, color }: PaseoLockupProps) {
  if (color !== undefined) {
    return <PaseoLockupMark height={height} color={color} />;
  }
  return <ThemedPaseoLockup height={height} />;
}
