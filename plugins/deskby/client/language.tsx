import { defineTranslations, useRpc, useTranslation } from "@getpaseo/plugin/client";
import { createElement, useEffect, type ComponentType } from "react";
import { setLocale } from "../shared/text.ts";
import { useLocale } from "../shared/work";

/** Tên các mục trong menu do app vẽ nên phải khai theo cách của app. */
export const names = defineTranslations({
  resources: {
    en: { news: "Notifications", rooms: "Rooms", schedule: "Schedule", projects: "Projects", chats: "Chats", chatsHint: "Chats by day, one tap to open" },
    vi: { news: "Thông báo", rooms: "Phòng", schedule: "Lịch", projects: "Dự án", chats: "Trò chuyện", chatsHint: "Danh sách chat theo ngày, bấm là vào thẳng" },
  },
});

/** Bọc mọi màn của Deskby: chữ theo đúng ngôn ngữ của app, app đổi ngôn ngữ thì vẽ lại ngay. */
export function inLanguage<P extends object>(Component: ComponentType<P>): ComponentType<P> {
  return function InLanguage(props: P) {
    setLocale(useTranslation(names).locale);
    return createElement(Component, props);
  };
}

/** Báo ngôn ngữ cho máy tính để thông báo đẩy cũng đúng tiếng. */
export function useTellLocale(): void {
  const { locale } = useTranslation(names);
  const tell = useRpc(useLocale);
  useEffect(() => { tell({ locale }).catch(() => {}); }, [locale]);
}
