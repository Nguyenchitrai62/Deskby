import type { PhotoId } from "./catalog";

/**
 * Khoảng sáng tối được giữ lại của ảnh riêng. Từ `knee` trở đi thì ghìm dần và không vượt quá `knee + room`.
 * `photoDark` tính theo độ sáng, `photoLight` tính theo độ tối.
 */
export const PHOTO_LIMIT = {
  photoDark: { knee: 0.14, room: 0.38 },
  photoLight: { knee: 0.12, room: 0.3 },
} as const satisfies Record<PhotoId, { knee: number; room: number }>;

/** Ảnh sáng hơn mức này thì dùng chữ tối. */
const LIGHT_FROM = 0.48;

/** Chọn bảng màu theo độ sáng trung bình của ảnh đã thu nhỏ, `pixels` là RGBA. */
export function photoTone(pixels: ArrayLike<number>): PhotoId {
  let sum = 0;
  const count = Math.floor(pixels.length / 4);
  for (let at = 0; at < count * 4; at += 4) {
    sum += (0.3 * pixels[at] + 0.59 * pixels[at + 1] + 0.11 * pixels[at + 2]) / 255;
  }
  return count > 0 && sum / count > LIGHT_FROM ? "photoLight" : "photoDark";
}

/** Cạnh dài tối đa khi lưu: đủ nét cho màn máy tính mà file chỉ vài trăm KB. */
export const PHOTO_EDGE = 2000;

export function fitPhoto(width: number, height: number): { width: number; height: number } {
  const ratio = Math.min(1, PHOTO_EDGE / Math.max(width, height, 1));
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}
