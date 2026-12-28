import { useEffect, useRef } from "react";
import { useAppSettings } from "@/hooks/use-settings";
import { THEME_OPTIONS } from "@/styles/theme";
import { isPhotoId } from "./catalog";
import { useSceneLook, type SceneLook } from "./look-store";

/** Giao diện đang dùng, để plugin Deskby mang sang máy khác của cùng một người. */
export interface SharedLook extends SceneLook {
  theme: string;
  at: number;
}

export interface LookDoor {
  /** null khi người dùng tắt dùng chung giao diện. */
  get(): SharedLook | null;
  apply(look: SharedLook): void;
  subscribe(listener: () => void): () => void;
}

const listeners = new Set<() => void>();

/** Ghi lại mỗi lần người dùng đổi giao diện và mở cửa cho plugin đọc, đặt giao diện. */
export function LookSync() {
  const { settings, updateSettings, isLoading } = useAppSettings();
  const { motion, clarity, intro, sync, changedAt, set } = useSceneLook();
  const signature = JSON.stringify([settings.theme, motion, clarity, intro]);
  const known = useRef<string | null>(null);
  const current = useRef<SharedLook | null>(null);

  useEffect(() => {
    if (isLoading) return;
    // Lần đọc đầu tiên là trạng thái có sẵn, không phải người dùng vừa đổi.
    if (known.current === null) known.current = signature;
    else if (known.current !== signature) {
      known.current = signature;
      set({ changedAt: Date.now() });
    }
  }, [isLoading, set, signature]);

  useEffect(() => {
    current.current =
      sync && !isLoading ? { theme: settings.theme, motion, clarity, intro, at: changedAt } : null;
    for (const listener of listeners) listener();
  }, [changedAt, clarity, intro, isLoading, motion, settings.theme, sync]);

  useEffect(() => {
    const app = globalThis.__DESKBY_APP__;
    if (!app) return;
    app.look = {
      get: () => current.current,
      apply: (look) => {
        const theme = THEME_OPTIONS.find((option) => option.name === look.theme)?.name;
        // Ảnh riêng nằm ở máy đã chọn nó, máy này không có nên giữ giao diện đang dùng.
        if (!theme || isPhotoId(theme)) return;
        known.current = JSON.stringify([theme, look.motion, look.clarity, look.intro]);
        set({
          motion: look.motion,
          clarity: look.clarity,
          intro: look.intro,
          changedAt: look.at,
        });
        void updateSettings({ theme });
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  }, [set, updateSettings]);
  return null;
}
