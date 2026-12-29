import type { ReactNode } from "react";
import type { PinDropAreaProps } from "./types";

/**
 * Drag a chat into Pinned. Web and desktop only: on native each sidebar sequence is its own
 * draggable-flatlist, and a row cannot leave it. Phones pin from the chat's menu.
 */
export function PinDropArea({ children }: PinDropAreaProps): ReactNode {
  return children(null);
}

export function PinDropStart(): ReactNode {
  return null;
}
