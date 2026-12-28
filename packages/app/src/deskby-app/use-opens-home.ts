import { useIsCompactFormFactor } from "@/constants/layout";
import { isDeskbyApp } from "./index";

/** Trên điện thoại, app Deskby mở ra màn chính thay vì chat xem lần trước. */
export function useOpensDeskbyHome(): boolean {
  return useIsCompactFormFactor() && isDeskbyApp();
}
