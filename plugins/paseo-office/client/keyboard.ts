import { useEffect, useRef, useState } from "react";
import { Dimensions, Keyboard, Platform, type View } from "react-native";

/** Phần bàn phím che lên khung này. App Paseo vẽ tràn viền nên Android không tự co màn hình lại. */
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
