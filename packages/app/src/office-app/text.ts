import { useCallback } from "react";
import { useTranslation } from "react-i18next";

const TEXT = {
  chat: { vi: "Trò chuyện", en: "Chat" },
  projects: { vi: "Dự án", en: "Projects" },
  rooms: { vi: "Phòng", en: "Rooms" },
  schedule: { vi: "Lịch", en: "Schedule" },
  hasNew: { vi: "có mới", en: "new" },
  newChat: { vi: "Chat mới", en: "New chat" },
  search: { vi: "Tìm", en: "Search" },
  news: { vi: "Có gì mới", en: "What's new" },
  asking: { vi: "Cần bạn", en: "Needs you" },
  done: { vi: "Vừa xong", en: "Just finished" },
  running: { vi: "Đang chạy", en: "Running" },
  files: { vi: "File và thay đổi", en: "Files and changes" },
  savedToDownloads: { vi: "Đã lưu vào thư mục Tải xuống", en: "Saved to Downloads" },
  open: { vi: "Mở", en: "Open" },
  scenes: { vi: "Cảnh động", en: "Living scenes" },
  sceneMotion: { vi: "Chuyển động", en: "Motion" },
  sceneMotionHint: {
    vi: "Tắt đi thì cảnh đứng yên, đỡ tốn pin",
    en: "Turn off for a still scene that saves battery",
  },
  sceneClarity: { vi: "Độ rõ của cảnh", en: "Scene clarity" },
  sceneClarityHint: {
    vi: "Rõ thì đẹp hơn, nhạt thì dễ đọc hơn",
    en: "Clearer looks better, softer reads easier",
  },
  claritySoft: { vi: "Nhạt", en: "Soft" },
  clarityNormal: { vi: "Vừa", en: "Medium" },
  clarityClear: { vi: "Rõ", en: "Clear" },
  sceneIntro: { vi: "Màn mở đầu", en: "Opening" },
  sceneIntroHint: {
    vi: "Mở app thì cảnh hiện ra cùng lời chào",
    en: "Shows the scene and a greeting when the app opens",
  },
  sceneSync: { vi: "Dùng chung cho mọi máy", en: "Same on all devices" },
  sceneSyncHint: {
    vi: "Đổi ở điện thoại thì máy tính đổi theo, và ngược lại",
    en: "Change it on your phone and your computer follows, and the other way around",
  },
  photoChange: { vi: "Đổi ảnh", en: "Change photo" },
  photoRemove: { vi: "Bỏ ảnh", en: "Remove photo" },
  photoHint: {
    vi: "Ảnh chỉ nằm trên máy này, không gửi đi đâu",
    en: "The photo stays on this device and is never uploaded",
  },
  photoFailed: {
    vi: "Không mở được ảnh này, hãy thử ảnh khác",
    en: "This photo could not be opened, please try another",
  },
  morning: { vi: "Chào buổi sáng", en: "Good morning" },
  noon: { vi: "Chào buổi trưa", en: "Good afternoon" },
  afternoon: { vi: "Chào buổi chiều", en: "Good afternoon" },
  evening: { vi: "Chào buổi tối", en: "Good evening" },
} as const;
export type OfficeTextKey = keyof typeof TEXT;

/** Chữ của phần Office trong app, theo ngôn ngữ chọn trong Cài đặt. Ngôn ngữ khác tiếng Việt thì dùng tiếng Anh. */
export function officeText(key: OfficeTextKey, language: string): string {
  return TEXT[key][language.startsWith("vi") ? "vi" : "en"];
}

export function useOfficeLanguage(): "vi" | "en" {
  const { i18n } = useTranslation();
  return i18n.language.startsWith("vi") ? "vi" : "en";
}

export function useOfficeText(): (key: OfficeTextKey) => string {
  const language = useOfficeLanguage();
  return useCallback((key) => TEXT[key][language], [language]);
}
