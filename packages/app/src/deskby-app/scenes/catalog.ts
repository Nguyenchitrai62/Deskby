/**
 * Các bộ giao diện có cảnh nền. Mỗi bộ gồm tranh, chuyển động và bảng màu pha theo tranh. Tranh vẽ bằng
 * `tools/ve-canh.mjs` ở repo Deskby.
 */
export const DRAWN_IDS = ["sakura", "neon", "aurora", "ocean", "lofi", "summer", "halong"] as const;
export type DrawnId = (typeof DRAWN_IDS)[number];

/** Nền là ảnh của người dùng. Ảnh tối đi với chữ sáng, ảnh sáng đi với chữ tối, xem `photo-tone.ts`. */
export const PHOTO_IDS = ["photoDark", "photoLight"] as const;
export type PhotoId = (typeof PHOTO_IDS)[number];

export const SCENE_IDS = [...DRAWN_IDS, ...PHOTO_IDS] as const;
export type SceneId = (typeof SCENE_IDS)[number];

interface Palette {
  scheme: "dark" | "light";
  /** Màu nền gốc: mọi mặt thẻ, menu và lớp phủ đều pha từ đây. */
  base: string;
  raised: string;
  raised2: string;
  raised3: string;
  raised4: string;
  text: string;
  muted: string;
  faint: string;
  accent: string;
  accentBright: string;
  onAccent: string;
}

export const SCENES: Record<SceneId, { vi: string; en: string } & Palette> = {
  sakura: {
    vi: "Hoa anh đào",
    en: "Sakura dusk",
    scheme: "dark",
    base: "#1a1730",
    raised: "#262142",
    raised2: "#332c55",
    raised3: "#4b4275",
    raised4: "#64598f",
    text: "#fbf3f7",
    muted: "#cfc2d8",
    faint: "#9d90b0",
    accent: "#f2a0bb",
    accentBright: "#ffc4d6",
    onAccent: "#321527",
  },
  neon: {
    vi: "Phố mưa neon",
    en: "Neon rain",
    scheme: "dark",
    base: "#130f1e",
    raised: "#1e1830",
    raised2: "#2b2342",
    raised3: "#433762",
    raised4: "#5d4f80",
    text: "#f5effc",
    muted: "#c1b4d6",
    faint: "#8e80a8",
    accent: "#e66ad6",
    accentBright: "#7fe3f0",
    onAccent: "#2a0726",
  },
  aurora: {
    vi: "Cực quang",
    en: "Aurora",
    scheme: "dark",
    base: "#0b1724",
    raised: "#132435",
    raised2: "#1c3247",
    raised3: "#2e4b64",
    raised4: "#446680",
    text: "#eef8f8",
    muted: "#aec7ce",
    faint: "#7894a0",
    accent: "#56d6a8",
    accentBright: "#9af0cf",
    onAccent: "#04231a",
  },
  ocean: {
    vi: "Trăng trên biển",
    en: "Moonlit sea",
    scheme: "dark",
    base: "#0b1730",
    raised: "#132344",
    raised2: "#1d3159",
    raised3: "#304a7c",
    raised4: "#486499",
    text: "#f0f5ff",
    muted: "#b3c3e0",
    faint: "#7e91b5",
    accent: "#9cc1ff",
    accentBright: "#c9deff",
    onAccent: "#0a1c3d",
  },
  lofi: {
    vi: "Đêm mưa lofi",
    en: "Lofi night",
    scheme: "dark",
    base: "#141d20",
    raised: "#1e2a2d",
    raised2: "#2a393c",
    raised3: "#415458",
    raised4: "#5b7074",
    text: "#f8f3ea",
    muted: "#c6c4b8",
    faint: "#929488",
    accent: "#f2b066",
    accentBright: "#ffd09a",
    onAccent: "#2e1a05",
  },
  summer: {
    vi: "Trời mùa hè",
    en: "Summer sky",
    scheme: "light",
    base: "#f4faff",
    raised: "#e6f2fc",
    raised2: "#d5e8f8",
    raised3: "#bcd7ee",
    raised4: "#9fc2e0",
    text: "#10283c",
    muted: "#40607a",
    faint: "#5f7f98",
    accent: "#1a6fb8",
    accentBright: "#0f5c9e",
    onAccent: "#ffffff",
  },
  halong: {
    vi: "Bình minh Hạ Long",
    en: "Ha Long dawn",
    scheme: "light",
    base: "#fdf7ef",
    raised: "#f6ebdd",
    raised2: "#ecdcc9",
    raised3: "#d9c3aa",
    raised4: "#c1a88c",
    text: "#2d2620",
    muted: "#665748",
    faint: "#857462",
    accent: "#1c6f6c",
    accentBright: "#155a58",
    onAccent: "#ffffff",
  },
  photoDark: {
    vi: "Ảnh của bạn",
    en: "Your photo",
    scheme: "dark",
    base: "#14161b",
    raised: "#1f2229",
    raised2: "#2b2f38",
    raised3: "#434854",
    raised4: "#5d6371",
    text: "#f6f7f9",
    muted: "#c0c5cf",
    faint: "#8b919e",
    accent: "#a9c4ee",
    accentBright: "#cfe0fb",
    onAccent: "#111d30",
  },
  photoLight: {
    vi: "Ảnh của bạn",
    en: "Your photo",
    scheme: "light",
    base: "#f8f9fb",
    raised: "#eceef2",
    raised2: "#dfe2e8",
    raised3: "#c8cdd6",
    raised4: "#aab1bd",
    text: "#1b1f27",
    muted: "#454d5b",
    faint: "#6d7584",
    accent: "#35619e",
    accentBright: "#274f88",
    onAccent: "#ffffff",
  },
};

export function isPhotoId(name: string): name is PhotoId {
  return (PHOTO_IDS as readonly string[]).includes(name);
}

export function isSceneId(name: string): name is SceneId {
  return (SCENE_IDS as readonly string[]).includes(name);
}

/** Màu hex kèm độ đục, để mặt thẻ trong như kính mà vẫn đọc được chữ. */
export function glass(hex: string, opacity: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
}
