import { useId } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient as SvgLinearGradient, Rect, Stop } from "react-native-svg";
import { withUnistyles } from "react-native-unistyles";
import { HEADER_VEIL, type Theme } from "@/styles/theme";

export type EdgeFadeBackdrop = "surface0" | "surfaceWorkspace" | "surface3" | "surfaceSidebar";

// Over a scene the surface is see-through, so the fade takes the solid base and stays light.
function fadeFrom(theme: Theme, color: string): { color: string; strength: number } {
  return theme.scene
    ? { color: theme.colors.background, strength: HEADER_VEIL }
    : { color, strength: 1 };
}
const backdropColorMappings: Record<
  EdgeFadeBackdrop,
  (theme: Theme) => { color: string; strength: number }
> = {
  surface3: (theme) => ({ color: theme.colors.surface3, strength: 1 }),
  surface0: (theme) => fadeFrom(theme, theme.colors.surface0),
  surfaceWorkspace: (theme) => fadeFrom(theme, theme.colors.surfaceWorkspace),
  surfaceSidebar: (theme) => fadeFrom(theme, theme.colors.surfaceSidebar),
};

interface EdgeFadeSvgProps {
  gradientId: string;
  color: string;
  strength: number;
  edge: "top" | "bottom";
  solidFraction: number;
}

function EdgeFadeSvg({ gradientId, color, strength, edge, solidFraction }: EdgeFadeSvgProps) {
  const fromTop = edge === "top";
  return (
    <Svg width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <SvgLinearGradient
          id={gradientId}
          x1="0%"
          y1={fromTop ? "0%" : "100%"}
          x2="0%"
          y2={fromTop ? "100%" : "0%"}
        >
          {/* Vary opacity rather than interpolating toward `transparent`, which crosses black in
              some engines and leaves a grey fringe. Keep it to three stops: Android rendered a
              four-stop version far more transparent than its stops specify. */}
          <Stop offset={0} stopColor={color} stopOpacity={strength} />
          <Stop offset={solidFraction} stopColor={color} stopOpacity={strength} />
          <Stop offset={1} stopColor={color} stopOpacity={0} />
        </SvgLinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
    </Svg>
  );
}

const ThemedEdgeFadeSvg = withUnistyles(EdgeFadeSvg);

interface EdgeFadeProps {
  /** The solid edge; content dissolves moving away from it. */
  edge: "top" | "bottom";
  /** Share of the fade, measured from the solid edge, that stays fully opaque. */
  solidFraction: number;
  backdrop: EdgeFadeBackdrop;
  /** Position and size. Keep the fade inside its parent: Android clips overhanging children. */
  style: StyleProp<ViewStyle>;
  testID?: string;
}

/** Dissolves content into the surface behind chrome that floats over it. */
export function EdgeFade({ edge, solidFraction, backdrop, style, testID }: EdgeFadeProps) {
  // React-generated ids contain characters that are invalid inside SVG fragment references.
  const gradientId = `edge-fade-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <View style={style} pointerEvents="none" testID={testID}>
      <ThemedEdgeFadeSvg
        gradientId={gradientId}
        edge={edge}
        solidFraction={solidFraction}
        uniProps={backdropColorMappings[backdrop]}
      />
    </View>
  );
}
