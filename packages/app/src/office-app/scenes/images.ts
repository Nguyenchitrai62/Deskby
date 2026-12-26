import type { DrawnId } from "./catalog";

type Frames = Record<"tall" | "wide", number>;

/** Tranh dọc cho điện thoại, tranh ngang cho máy tính. */
export const SCENE_IMAGES: Record<DrawnId, Frames> = {
  sakura: {
    tall: require("../../../assets/scenes/sakura-doc.webp"),
    wide: require("../../../assets/scenes/sakura-ngang.webp"),
  },
  neon: {
    tall: require("../../../assets/scenes/neon-doc.webp"),
    wide: require("../../../assets/scenes/neon-ngang.webp"),
  },
  aurora: {
    tall: require("../../../assets/scenes/aurora-doc.webp"),
    wide: require("../../../assets/scenes/aurora-ngang.webp"),
  },
  ocean: {
    tall: require("../../../assets/scenes/ocean-doc.webp"),
    wide: require("../../../assets/scenes/ocean-ngang.webp"),
  },
  lofi: {
    tall: require("../../../assets/scenes/lofi-doc.webp"),
    wide: require("../../../assets/scenes/lofi-ngang.webp"),
  },
  summer: {
    tall: require("../../../assets/scenes/summer-doc.webp"),
    wide: require("../../../assets/scenes/summer-ngang.webp"),
  },
  halong: {
    tall: require("../../../assets/scenes/halong-doc.webp"),
    wide: require("../../../assets/scenes/halong-ngang.webp"),
  },
};
