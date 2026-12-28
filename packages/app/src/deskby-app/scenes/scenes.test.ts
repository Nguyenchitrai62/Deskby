import { describe, expect, it } from "vitest";
import { sceneCalm } from "./calm";
import { glass, isPhotoId, isSceneId, PHOTO_IDS, SCENE_IDS, SCENES } from "./catalog";
import { sceneShader } from "./effects";
import { fitPhoto, PHOTO_EDGE, PHOTO_LIMIT, photoTone } from "./photo-tone";
import { getNextThemePreference, THEME_OPTIONS } from "@/styles/theme";

function luminance(hex: string): number {
  const parts = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const [r, g, b] = parts.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe("bộ giao diện có cảnh", () => {
  it("chữ đọc được trên nền và trên nút", () => {
    for (const id of SCENE_IDS) {
      const scene = SCENES[id];
      expect(contrast(scene.text, scene.base), id).toBeGreaterThan(10);
      expect(contrast(scene.muted, scene.base), id).toBeGreaterThan(4.5);
      expect(contrast(scene.onAccent, scene.accent), id).toBeGreaterThan(4.5);
    }
  });

  it("màn trong suốt, khung nội dung đủ đục, menu vẫn đặc", () => {
    for (const option of THEME_OPTIONS) {
      if (!isSceneId(option.name) || !("theme" in option)) continue;
      expect(option.theme.scene).toBe(option.name);
      expect(option.theme.colors.surfacePage).toBe("transparent");
      expect(option.theme.colors.surfaceContent).toMatch(/^rgba\(/);
      expect(option.theme.colors.borderContent).toBe(option.theme.colors.border);
      expect(option.theme.colors.popover).toMatch(/^#/);
    }
    expect(glass("#1a1730", 0.5)).toBe("rgba(26, 23, 48, 0.5)");
  });

  it("mã vẽ chỉ dùng phần chung của GLSL và SkSL", () => {
    for (const id of SCENE_IDS) {
      for (const shape of ["tall", "wide"] as const) {
        expect(sceneShader(id, shape)).not.toMatch(/#define|texture2D|float2|undefined/);
      }
    }
  });

  it("màn chính rõ cảnh, trong chat thì dịu đi", () => {
    const chat = sceneCalm("/h/may/workspace/wks_1", false, "normal");
    expect(sceneCalm("/new", false, "normal")).toBeLessThan(0.3);
    expect(chat).toBeGreaterThan(0.6);
    expect(sceneCalm("/h/may/workspace/wks_1", false, "clear")).toBeLessThan(chat);
  });
});

describe("ảnh riêng làm nền", () => {
  const flat = (r: number, g: number, b: number) =>
    Array.from({ length: 64 }, () => [r, g, b, 255]).flat();
  const mix = (a: string, share: number, gray: number) => {
    const part = (at: number) =>
      Number.parseInt(a.slice(at, at + 2), 16) * share + gray * 255 * (1 - share);
    return `#${[1, 3, 5].map((at) => Math.round(part(at)).toString(16).padStart(2, "0")).join("")}`;
  };

  it("ảnh sáng dùng chữ tối, ảnh tối dùng chữ sáng", () => {
    expect(photoTone(flat(240, 240, 235))).toBe("photoLight");
    expect(photoTone(flat(30, 40, 60))).toBe("photoDark");
    expect(photoTone([])).toBe("photoDark");
  });

  it("chỗ gắt nhất của ảnh vẫn đọc được chữ, ở màn chính lẫn trong chat", () => {
    const worst = {
      photoDark: PHOTO_LIMIT.photoDark.knee + PHOTO_LIMIT.photoDark.room,
      photoLight: 1 - PHOTO_LIMIT.photoLight.knee - PHOTO_LIMIT.photoLight.room,
    };
    for (const id of PHOTO_IDS) {
      const { base, text, muted } = SCENES[id];
      const behind = (path: string) => mix(base, sceneCalm(path, false, "clear") * 0.84, worst[id]);
      // Màn chính chỉ có lời chào cỡ lớn nằm thẳng trên ảnh, còn lại đều có thẻ lót.
      expect(contrast(text, behind("/new")), id).toBeGreaterThan(3);
      expect(contrast(text, behind("/h/may/workspace/wks_1")), id).toBeGreaterThan(6);
      expect(contrast(muted, behind("/h/may/workspace/wks_1")), id).toBeGreaterThan(4.5);
    }
  });

  it("thu nhỏ ảnh lớn, giữ nguyên ảnh nhỏ và tỉ lệ", () => {
    expect(fitPhoto(4000, 3000)).toEqual({ width: PHOTO_EDGE, height: 1500 });
    expect(fitPhoto(3000, 4000)).toEqual({ width: 1500, height: PHOTO_EDGE });
    expect(fitPhoto(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("phím đổi nhanh giao diện không nhảy vào ảnh riêng", () => {
    expect(THEME_OPTIONS.some((option) => isPhotoId(option.name))).toBe(true);
    for (const option of THEME_OPTIONS) {
      expect(isPhotoId(getNextThemePreference(option.name))).toBe(false);
    }
  });
});
