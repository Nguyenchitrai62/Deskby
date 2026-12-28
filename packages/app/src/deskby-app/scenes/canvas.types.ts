import type { SceneId } from "./catalog";

export interface SceneCanvasProps {
  id: SceneId;
  /** Tranh có sẵn trong app, hoặc đường dẫn ảnh của người dùng. */
  source: number | string;
  shape: "tall" | "wide";
  /** 0 là nhìn rõ cảnh, 1 là lùi hẳn ra sau chữ. */
  calm: number;
  /** Lúc mở app cảnh lùi ra dần từ mức phóng này về 1. */
  zoom: number;
  animate: boolean;
}

/** Đủ mượt cho mưa và sóng mà đỡ tốn pin hơn nhiều so với vẽ theo nhịp màn hình. */
export const FRAME_MS = 1000 / 30;
/** Cảnh đứng yên vẫn cần một thời điểm đẹp để vẽ. */
export const STILL_TIME = 12;
export const CALM_MS = 420;
export const ZOOM_MS = 2200;

export function sceneBase(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}
