import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** Kiểu hiện thông báo trên thanh điều hướng dưới đáy: chấm đỏ trơn hoặc kèm số (tối đa 99+). */
export type BadgeStyle = "dot" | "count";

export function formatBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  const whole = Math.floor(count);
  return whole > 99 ? "99+" : String(whole);
}

interface OfficeBadgeStore {
  style: BadgeStyle;
  setStyle(style: BadgeStyle): void;
}

export const useOfficeBadgeStore = create<OfficeBadgeStore>()(
  persist(
    (set) => ({
      style: "count",
      setStyle: (style) => set({ style }),
    }),
    {
      name: "office-badge",
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ style }) => ({ style }),
    },
  ),
);
