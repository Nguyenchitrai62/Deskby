import { useCallback, useState } from "react";
import type { LayoutChangeEvent } from "react-native";

/** Hẹp hơn chừng này thì danh sách và nội dung không đứng cạnh nhau được. */
const TWO_PANES = 640;

/**
 * App chỉ báo cửa sổ rộng hay hẹp. Cửa sổ thu nhỏ mà menu trái còn mở thì chỗ thật của màn này hẹp hơn
 * nhiều, nên đo chính nó. Gắn `onLayout` vào khung ngoài cùng.
 */
export function useNarrow(compact: boolean): { narrow: boolean; onLayout(event: LayoutChangeEvent): void } {
  const [tight, setTight] = useState(false);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0) setTight(width < TWO_PANES);
  }, []);
  return { narrow: compact || tight, onLayout };
}
