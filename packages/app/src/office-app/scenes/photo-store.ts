import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { SavedPhoto } from "./photo-file.types";
import { loadPhoto, releasePhoto } from "./photo-file";

interface PhotoStore {
  /** Ảnh riêng đang cất trên máy này, null khi chưa chọn. */
  photo: SavedPhoto | null;
  setPhoto(photo: SavedPhoto | null): void;
}

export const usePhotoStore = create<PhotoStore>()(
  persist((set) => ({ photo: null, setPhoto: (photo) => set({ photo }) }), {
    name: "office-photo",
    version: 1,
    storage: createJSONStorage(() => AsyncStorage),
    partialize: ({ photo }) => ({ photo }),
  }),
);

/** Đường dẫn ảnh riêng để vẽ, null khi chưa cần, chưa đọc xong hoặc ảnh không còn. */
export function usePhotoUri(wanted: boolean): string | null {
  const name = usePhotoStore((state) => state.photo?.name ?? null);
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted || !name) return;
    let stopped = false;
    let loaded: string | null = null;
    const read = async () => {
      try {
        const next = await loadPhoto(name);
        if (stopped) {
          if (next) releasePhoto(next);
          return;
        }
        loaded = next;
        setUri(next);
      } catch (error) {
        console.error("[OfficePhoto] Failed to read the photo:", error);
      }
    };
    void read();
    return () => {
      stopped = true;
      setUri(null);
      if (loaded) releasePhoto(loaded);
    };
  }, [name, wanted]);
  return uri;
}
