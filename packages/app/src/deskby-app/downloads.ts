import { requireOptionalNativeModule } from "expo-modules-core";

interface DownloadsModule {
  saveToDownloads(uri: string, name: string, mime: string | null): Promise<string>;
  openSaved(uri: string): Promise<void>;
}

const native = requireOptionalNativeModule<DownloadsModule>("DeskbyUpdate");

/**
 * Cất file vào thư mục Tải xuống của điện thoại và trả về địa chỉ để mở. Máy không làm được thì trả về
 * null, nơi gọi mở bảng chia sẻ như Paseo gốc.
 */
export async function saveToDownloads(
  uri: string,
  name: string,
  mime: string | null,
): Promise<string | null> {
  if (!native) return null;
  try {
    return await native.saveToDownloads(uri, name, mime);
  } catch {
    return null;
  }
}

export function openSavedDownload(uri: string): void {
  void native?.openSaved(uri);
}
