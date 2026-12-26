import * as ImagePicker from "expo-image-picker";
import { useCallback, useState } from "react";
import { useToast } from "@/contexts/toast-api-context";
import { useAppSettings } from "@/hooks/use-settings";
import { useOfficeText } from "../text";
import { removePhoto, savePhoto } from "./photo-file";
import { usePhotoStore } from "./photo-store";

function forget(name: string): void {
  removePhoto(name).catch((error: unknown) =>
    console.error("[OfficePhoto] Failed to remove the photo:", error),
  );
}

/** Chọn, đổi, bỏ ảnh riêng làm nền. */
export function usePhotoChoice() {
  const text = useOfficeText();
  const { updateSettings } = useAppSettings();
  const toast = useToast();
  const photo = usePhotoStore((state) => state.photo);
  const setPhoto = usePhotoStore((state) => state.setPhoto);
  const [busy, setBusy] = useState(false);

  const pick = useCallback(async () => {
    if (busy) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"] });
      const picked = result.canceled ? null : result.assets[0];
      if (!picked) return;
      setBusy(true);
      const old = usePhotoStore.getState().photo;
      // Tên mới mỗi lần để nơi vẽ biết là ảnh khác.
      const saved = await savePhoto(`office-photo-${Date.now()}`, picked);
      setPhoto(saved);
      await updateSettings({ theme: saved.tone });
      if (old) forget(old.name);
    } catch (error) {
      console.error("[OfficePhoto] Failed to use the photo:", error);
      toast.error(text("photoFailed"));
    } finally {
      setBusy(false);
    }
  }, [busy, setPhoto, text, toast, updateSettings]);

  const apply = useCallback(() => {
    if (photo) void updateSettings({ theme: photo.tone });
    else void pick();
  }, [photo, pick, updateSettings]);

  const remove = useCallback(async () => {
    await updateSettings({ theme: "auto" });
    setPhoto(null);
    if (photo) forget(photo.name);
  }, [photo, setPhoto, updateSettings]);

  return { photo, busy, pick, apply, remove };
}
