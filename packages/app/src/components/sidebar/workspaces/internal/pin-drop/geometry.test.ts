import { describe, expect, it } from "vitest";
import { insertPinnedKey, PIN_STRIP_HEIGHT, resolvePinDrop, type PinDropLayout } from "./geometry";

const list = { top: 100, bottom: 700, left: 0, right: 300 };
const pinned: PinDropLayout = {
  list,
  sectionsTop: 250,
  pinned: { top: 250, bottom: 350 },
  rows: [
    { key: "a", top: 280, bottom: 310 },
    { key: "b", top: 310, bottom: 340 },
  ],
};

describe("resolvePinDrop", () => {
  it("offers the Pinned section and the place between its rows", () => {
    expect(resolvePinDrop(pinned, { x: 50, y: 312 })).toEqual({
      target: { kind: "section", over: true, top: 150, height: 100, line: 210 },
      slot: { side: "before", key: "b" },
    });
    expect(resolvePinDrop(pinned, { x: 50, y: 338 }).slot).toEqual({ side: "after", key: "b" });
  });

  it("does not take a pointer below the section or outside the sidebar", () => {
    expect(resolvePinDrop(pinned, { x: 50, y: 400 }).target.over).toBe(false);
    expect(resolvePinDrop(pinned, { x: 900, y: 312 }).target.over).toBe(false);
    expect(resolvePinDrop(pinned, null).target.over).toBe(false);
  });

  it("shows a strip where the sections begin when nothing is pinned", () => {
    const layout = { ...pinned, pinned: null, rows: [] };
    expect(resolvePinDrop(layout, { x: 50, y: 260 })).toEqual({
      target: { kind: "strip", over: true, top: 150, height: PIN_STRIP_HEIGHT },
      slot: null,
    });
  });

  it("holds the strip at the top once the Pinned section has scrolled away", () => {
    const layout = {
      ...pinned,
      sectionsTop: -200,
      pinned: { top: -200, bottom: 110 },
      rows: [{ key: "a", top: 80, bottom: 110 }],
    };
    expect(resolvePinDrop(layout, { x: 50, y: 120 })).toEqual({
      target: { kind: "strip", over: true, top: 0, height: PIN_STRIP_HEIGHT },
      slot: null,
    });
  });
});

describe("insertPinnedKey", () => {
  it("puts the chat where it was dropped", () => {
    expect(insertPinnedKey(["a", "b"], "c", { side: "before", key: "b" })).toEqual(["a", "c", "b"]);
    expect(insertPinnedKey(["a", "b"], "c", { side: "after", key: "b" })).toEqual(["a", "b", "c"]);
  });

  it("puts it first when it was dropped on the strip", () => {
    expect(insertPinnedKey(["a", "b"], "c", null)).toEqual(["c", "a", "b"]);
    expect(insertPinnedKey([], "c", null)).toEqual(["c"]);
  });
});
