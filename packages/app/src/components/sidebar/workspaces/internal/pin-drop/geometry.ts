export interface Edges {
  top: number;
  bottom: number;
}

export interface PinDropLayout {
  /** The list's visible area, in window coordinates. */
  list: Edges & { left: number; right: number };
  /** Where the sections begin, below whatever scrolls ahead of them. */
  sectionsTop: number;
  /** The Pinned section, or null when nothing is pinned. */
  pinned: Edges | null;
  /** The rows drawn in the Pinned section, top to bottom. */
  rows: readonly (Edges & { key: string })[];
}

/** What to draw while a chat is dragged. Offsets are from the top of the list. */
export type PinDropTarget =
  | { kind: "strip"; over: boolean; top: number; height: number }
  | { kind: "section"; over: boolean; top: number; height: number; line: number | null };

/** The pinned chat the dropped one goes in front of or behind, or null for the front of the list. */
export type PinDropSlot = { side: "before" | "after"; key: string } | null;

export const PIN_STRIP_HEIGHT = 40;
/** The Pinned section takes the drop itself only while this much of it is on screen. */
const MIN_VISIBLE_SECTION = 28;
/** How far outside the target the pointer may be and still count. */
const REACH = 8;

/**
 * Where a dragged chat can be pinned. The Pinned section is the target while it is on screen.
 * Otherwise a strip stands in for it, held at the top of the list so it is reachable from any
 * scroll position.
 */
export function resolvePinDrop(
  layout: PinDropLayout,
  pointer: { x: number; y: number } | null,
): { target: PinDropTarget; slot: PinDropSlot } {
  const { list, pinned, rows } = layout;
  const isOver = (top: number, bottom: number) =>
    pointer !== null &&
    pointer.x >= list.left &&
    pointer.x <= list.right &&
    pointer.y >= top - REACH &&
    pointer.y <= bottom + REACH;

  if (pinned) {
    const top = Math.max(pinned.top, list.top);
    const bottom = Math.min(pinned.bottom, list.bottom);
    if (bottom - top >= MIN_VISIBLE_SECTION) {
      const over = isOver(top, bottom);
      const place = over && pointer ? resolveSlot(rows, pointer.y) : { slot: null, line: null };
      return {
        target: {
          kind: "section",
          over,
          top: top - list.top,
          height: bottom - top,
          line: place.line === null ? null : place.line - list.top,
        },
        slot: place.slot,
      };
    }
  }

  const top = Math.min(
    Math.max(layout.sectionsTop, list.top),
    Math.max(list.bottom - PIN_STRIP_HEIGHT, list.top),
  );
  return {
    target: {
      kind: "strip",
      over: isOver(top, top + PIN_STRIP_HEIGHT),
      top: top - list.top,
      height: PIN_STRIP_HEIGHT,
    },
    slot: null,
  };
}

function resolveSlot(
  rows: PinDropLayout["rows"],
  y: number,
): { slot: PinDropSlot; line: number | null } {
  for (const row of rows) {
    if (y < (row.top + row.bottom) / 2) {
      return { slot: { side: "before", key: row.key }, line: row.top };
    }
  }
  const last = rows.at(-1);
  return last
    ? { slot: { side: "after", key: last.key }, line: last.bottom }
    : { slot: null, line: null };
}

/** The pinned order once `key` is dropped in `slot`. */
export function insertPinnedKey(
  pinnedKeys: readonly string[],
  key: string,
  slot: PinDropSlot,
): string[] {
  const next = pinnedKeys.filter((candidate) => candidate !== key);
  const neighbour = slot ? next.indexOf(slot.key) : -1;
  const index = neighbour < 0 ? 0 : neighbour + (slot?.side === "after" ? 1 : 0);
  next.splice(index, 0, key);
  return next;
}
