import type { PostProcessorModule } from "i18next";

/** Màn chào, các bước cài đặt lần đầu, và lời mời quét mã QR. */
const RENAMED = ["onboarding.", "devices.invite.", "pairing.device.hint"];

/**
 * Những màn trên gọi app là Deskby, ở mọi ngôn ngữ. Bản dịch của Paseo giữ nguyên để dễ lấy bản mới.
 * File này được nạp cùng bản dịch, nên không gọi `isOfficeApp` để khỏi kéo cả app theo.
 */
export const deskbyName: PostProcessorModule = {
  type: "postProcessor",
  name: "deskbyName",
  process: (value: string, key: string | string[]) =>
    globalThis.__OFFICE_APP__ !== undefined &&
    RENAMED.some((prefix) => String(key).startsWith(prefix))
      ? value.replaceAll("Paseo", "Deskby")
      : value,
};
