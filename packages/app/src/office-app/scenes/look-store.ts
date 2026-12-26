import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** Cảnh rõ tới đâu ở sau chữ. */
export type SceneClarity = "soft" | "normal" | "clear";

export interface SceneLook {
  motion: boolean;
  clarity: SceneClarity;
  intro: boolean;
}

interface SceneLookStore extends SceneLook {
  /** Dùng chung giao diện giữa điện thoại và máy tính. */
  sync: boolean;
  /** Lần cuối người dùng tự đổi giao diện trên máy này, để máy đổi sau cùng thắng. */
  changedAt: number;
  set(next: Partial<Omit<SceneLookStore, "set">>): void;
}

export const useSceneLook = create<SceneLookStore>()(
  persist(
    (set) => ({
      motion: true,
      clarity: "normal",
      intro: true,
      sync: true,
      changedAt: 0,
      set: (next) => set(next),
    }),
    {
      name: "office-scene",
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ motion, clarity, intro, sync, changedAt }) => ({
        motion,
        clarity,
        intro,
        sync,
        changedAt,
      }),
    },
  ),
);
