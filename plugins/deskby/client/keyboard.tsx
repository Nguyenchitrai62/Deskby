import { ScrollView } from "@getpaseo/plugin/client/ui";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentProps } from "react";
import { Dimensions, Keyboard, Platform, View, type ScrollView as NativeScrollView } from "react-native";

/** Phần bàn phím che lên khung này. App vẽ tràn viền nên Android không tự co màn hình lại. */
export function useKeyboardSpace() {
  const frame = useRef<View>(null);
  const [space, setSpace] = useState(0);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", ({ endCoordinates }) => {
      frame.current?.measureInWindow((_x, y, _w, height) => {
        const bottom = y + height;
        const byTop = bottom - endCoordinates.screenY;
        const bySize = bottom - (Dimensions.get("window").height - endCoordinates.height);
        setSpace(Math.max(0, byTop > 1 ? byTop : bySize));
      });
    });
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setSpace(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return { frame, space };
}

/** Khung có form gọi hàm này khi một ô được bấm vào, để cuộn cả ô lên trên bàn phím. */
const Reveal = createContext<((field: View | null) => void) | null>(null);
export const useReveal = () => useContext(Reveal);

/** Chừa thêm dưới ô cho nút bấm nằm ngay sau nó. */
const ROOM_FOR_BUTTON = 76;

/** ScrollView cho màn có ô nhập: bàn phím mở thì khung co lại và ô đang gõ luôn nằm trong tầm mắt. */
export function FormScroll({ style, children, ...props }: ComponentProps<typeof ScrollView>) {
  const { frame, space } = useKeyboardSpace();
  const list = useRef<NativeScrollView>(null);
  const offset = useRef(0);
  const field = useRef<View | null>(null);
  const reveal = useCallback(() => {
    // Đợi khung co xong rồi mới đo.
    setTimeout(() => {
      frame.current?.measureInWindow((_x, top, _w, height) => {
        const bottom = top + height - space;
        field.current?.measureInWindow((_fx, y, _fw, h) => {
          const down = y + h + ROOM_FOR_BUTTON - bottom;
          const move = down > 0 ? Math.min(down, y - top - 8) : Math.min(0, y - top - 8);
          if (Math.abs(move) > 1) list.current?.scrollTo({ y: Math.max(0, offset.current + move), animated: true });
        });
      });
    }, 60);
  }, [frame, space]);
  const onField = useCallback((next: View | null) => { field.current = next; if (next && space) reveal(); }, [reveal, space]);
  useEffect(() => { if (space) reveal(); }, [reveal, space]);
  return (
    <Reveal.Provider value={onField}>
      <View ref={frame} collapsable={false} style={[{ flex: 1, paddingBottom: space }, style]}>
        <ScrollView ref={list} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={16} onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y; }} {...props}>{children}</ScrollView>
      </View>
    </Reveal.Provider>
  );
}
