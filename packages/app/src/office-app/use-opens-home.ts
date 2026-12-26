import { useIsCompactFormFactor } from "@/constants/layout";
import { isOfficeApp } from "./index";

/** Trên điện thoại, app Office mở ra màn chính thay vì chat xem lần trước. */
export function useOpensOfficeHome(): boolean {
  return useIsCompactFormFactor() && isOfficeApp();
}
