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
  news: { vi: "Thông báo", en: "Notifications" },
  more: { vi: "Thêm", en: "More" },
  settings: { vi: "Cài đặt", en: "Settings" },
  cancel: { vi: "Thôi", en: "Cancel" },
  removeChat: { vi: "Bỏ khỏi Deskby", en: "Remove from Deskby" },
  removeChatTitle: { vi: "Bỏ chat này khỏi Deskby?", en: "Remove this chat from Deskby?" },
  removeChatConfirm: { vi: "Bỏ", en: "Remove" },
  removeChatRunning: {
    vi: "Agent đang chạy sẽ dừng.",
    en: "The running agent will stop.",
  },
  removeChatNote: {
    vi: "Phiên gốc trong Claude, Codex và file trên máy không bị đụng tới. Cần lại thì vào Mở phiên cũ để nhập.",
    en: "The original session in Claude or Codex and the files on disk are not touched. To get it back, import the session again.",
  },
  badgeSection: { vi: "Thanh điều hướng", en: "Navigation bar" },
  badgeStyle: { vi: "Huy hiệu thông báo", en: "Notification badge" },
  badgeStyleHint: {
    vi: "Hiện chấm đỏ gọn hoặc kèm số tin mới (tối đa 99+) trên các tab",
    en: "Show a compact red dot or the unread count (up to 99+) on tabs",
  },
  badgeDot: { vi: "Chấm đỏ", en: "Dot" },
  badgeCount: { vi: "Kèm số", en: "Count" },
  dropToPin: { vi: "Thả vào đây để ghim", en: "Drop here to pin" },
  asking: { vi: "Cần bạn", en: "Needs you" },
  done: { vi: "Đã xong", en: "Finished" },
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
  connectPhone: { vi: "Kết nối điện thoại bằng mã QR", en: "Connect your phone with a QR code" },
  openAndShowQr: {
    vi: "Mở Deskby trên máy tính, bấm Kết nối điện thoại bằng mã QR",
    en: "Open Deskby on the computer and choose Connect your phone with a QR code",
  },
  thenScan: { vi: "Quét mã đó bằng nút bên dưới", en: "Scan that code with the button below" },
  thenPaste: {
    vi: "Chép link dưới mã QR rồi dán vào đây",
    en: "Copy the link under the code and paste it here",
  },
  backendStarting: { vi: "Đang mở Deskby trên máy này", en: "Starting Deskby on this computer" },
  backendStartingHint: {
    vi: "Lần đầu có thể mất một hai phút, xong app tự vào",
    en: "The first time can take a minute or two, then the app opens by itself",
  },
  backendFailed: { vi: "Chưa nối được với máy này", en: "Could not connect to this computer" },
  backendFailedHint: {
    vi: "Bấm chuột phải vào biểu tượng Deskby cạnh đồng hồ, chọn Thoát hẳn rồi mở lại",
    en: "Right-click the Deskby icon next to the clock, choose Quit, then open it again",
  },
} as const;
export type DeskbyTextKey = keyof typeof TEXT;

/** Chữ của phần Deskby trong app, theo ngôn ngữ chọn trong Cài đặt. Ngôn ngữ khác tiếng Việt thì dùng tiếng Anh. */
export function deskbyText(key: DeskbyTextKey, language: string): string {
  return TEXT[key][language.startsWith("vi") ? "vi" : "en"];
}

export function useDeskbyLanguage(): "vi" | "en" {
  const { i18n } = useTranslation();
  return i18n.language.startsWith("vi") ? "vi" : "en";
}

export function useDeskbyText(): (key: DeskbyTextKey) => string {
  const language = useDeskbyLanguage();
  return useCallback((key) => TEXT[key][language], [language]);
}
