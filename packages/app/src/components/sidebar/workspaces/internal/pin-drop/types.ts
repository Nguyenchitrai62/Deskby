import type { ReactNode } from "react";
import type { DraggableListDropZone } from "@/components/draggable-list.types";

export interface PinDropInput {
  /** Every pinned chat in the order shown, including rows behind "Show more" or a fold. */
  getPinnedKeys: () => string[];
  /** Pins the chat and stores the new pinned order. */
  onPin: (key: string, pinnedOrder: string[]) => void;
}

export interface PinDropAreaProps extends PinDropInput {
  /** The list. Its rows drag into `zone`, which is null where dragging into Pinned is not offered. */
  children: (zone: DraggableListDropZone | null) => ReactNode;
}
