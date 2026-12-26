import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export interface RecentChat {
  agentId: string;
  title: string;
  state: "asking" | "done" | "running" | "idle";
}

/** Những gì plugin Office báo cho app để vẽ màn chính và thanh tab. */
export interface OfficeHome {
  serverId: string;
  /** Tên người dùng trong Office, rỗng khi chưa vào Office. */
  name: string;
  chats: number;
  rooms: number;
  schedule: number;
  /** Tổng số việc ở "Có gì mới". */
  news: number;
  recent: RecentChat[];
}

interface HomeStore {
  home: OfficeHome | null;
  publish(home: OfficeHome): void;
}

/** Lưu lại để mở app là có ngay tên, chat gần đây và thanh tab, không phải chờ nối xong máy. */
export const useOfficeHomeStore = create<HomeStore>()(
  persist(
    (set, get) => ({
      home: null,
      publish: (home) => {
        if (JSON.stringify(home) !== JSON.stringify(get().home)) set({ home });
      },
    }),
    {
      name: "office-home",
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ home }) => ({ home }),
    },
  ),
);
