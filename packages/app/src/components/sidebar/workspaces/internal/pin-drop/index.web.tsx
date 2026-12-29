import Pin from "lucide-react-native/icons/pin";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { DraggableListDropZone } from "@/components/draggable-list.types";
import { useDeskbyText } from "@/deskby-app/text";
import type { Theme } from "@/styles/theme";
import {
  insertPinnedKey,
  resolvePinDrop,
  type PinDropLayout,
  type PinDropSlot,
  type PinDropTarget,
} from "./geometry";
import type { PinDropAreaProps, PinDropInput } from "./types";

const START_DATASET = { pinDropStart: "true" };
const ThemedPin = withUnistyles(Pin);
const accentColor = (theme: Theme) => ({ color: theme.colors.accentBright });
const mutedColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

function readLayout(list: HTMLElement): PinDropLayout {
  const bounds = list.getBoundingClientRect();
  const start = list.querySelector("[data-pin-drop-start]");
  const section = list.querySelector('[data-testid="sidebar-pinned-section"]');
  const rows = Array.from(section?.querySelectorAll<HTMLElement>("[data-sidebar-row]") ?? []);
  return {
    list: bounds,
    sectionsTop: start?.getBoundingClientRect().top ?? bounds.top,
    pinned: section?.getBoundingClientRect() ?? null,
    rows: rows.map((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return { key: row.dataset.sidebarRow ?? "", top, bottom };
    }),
  };
}

function sameTarget(a: PinDropTarget | null, b: PinDropTarget | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.kind === b.kind &&
    a.over === b.over &&
    a.top === b.top &&
    a.height === b.height &&
    (a.kind === "section" ? a.line : null) === (b.kind === "section" ? b.line : null)
  );
}

/**
 * Follows the pointer while a row is dragged. Each sidebar sequence has its own dnd-kit context,
 * so the drop target lives outside all of them and reads the pointer itself.
 */
class PinDropSession implements DraggableListDropZone {
  private readonly listeners = new Set<() => void>();
  private target: PinDropTarget | null = null;
  private slot: PinDropSlot = null;
  private pointer: { x: number; y: number } | null = null;
  private active = false;

  constructor(
    private readonly getList: () => HTMLElement | null,
    private readonly getInput: () => PinDropInput,
  ) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getTarget = () => this.target;

  readonly begin = () => {
    this.end();
    this.active = true;
    // Capture, so the target is current by the time dnd-kit's own document listeners run.
    window.addEventListener("mousemove", this.handleMouse, true);
    window.addEventListener("touchmove", this.handleTouch, true);
    window.addEventListener("scroll", this.update, true);
    for (const type of RELEASE_EVENTS) window.addEventListener(type, this.handleRelease, true);
    this.update();
  };

  readonly isOver = () => this.target?.over ?? false;

  readonly drop = (key: string) => {
    const over = this.isOver();
    const slot = this.slot;
    this.end();
    if (!over) return false;
    const { getPinnedKeys, onPin } = this.getInput();
    onPin(key, insertPinnedKey(getPinnedKeys(), key, slot));
    return true;
  };

  readonly end = () => {
    if (!this.active) return;
    this.active = false;
    this.pointer = null;
    this.slot = null;
    window.removeEventListener("mousemove", this.handleMouse, true);
    window.removeEventListener("touchmove", this.handleTouch, true);
    window.removeEventListener("scroll", this.update, true);
    for (const type of RELEASE_EVENTS) window.removeEventListener(type, this.handleRelease, true);
    this.publish(null);
  };

  // The dragged row's list can unmount mid-drag and never report an end. Runs after dnd-kit's drop.
  private readonly handleRelease = () => {
    setTimeout(this.end, 0);
  };

  private readonly handleMouse = (event: MouseEvent) => {
    this.pointer = { x: event.clientX, y: event.clientY };
    this.update();
  };

  private readonly handleTouch = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!touch) return;
    this.pointer = { x: touch.clientX, y: touch.clientY };
    this.update();
  };

  private readonly update = () => {
    const list = this.getList();
    if (!list) return;
    const { target, slot } = resolvePinDrop(readLayout(list), this.pointer);
    this.slot = slot;
    this.publish(target);
  };

  private publish(target: PinDropTarget | null) {
    if (sameTarget(this.target, target)) return;
    this.target = target;
    for (const listener of this.listeners) listener();
  }
}

const RELEASE_EVENTS = ["mouseup", "touchend", "touchcancel"] as const;

export function PinDropArea({ children, getPinnedKeys, onPin }: PinDropAreaProps): ReactNode {
  const listRef = useRef<View>(null);
  const inputRef = useRef<PinDropInput>({ getPinnedKeys, onPin });
  useEffect(() => {
    inputRef.current = { getPinnedKeys, onPin };
  }, [getPinnedKeys, onPin]);
  const [session] = useState(
    () =>
      new PinDropSession(
        () => listRef.current as unknown as HTMLElement | null,
        () => inputRef.current,
      ),
  );
  useEffect(() => session.end, [session]);
  return (
    <View ref={listRef} style={styles.area}>
      {children(session)}
      <PinDropOverlay session={session} />
    </View>
  );
}

/** Marks where the sections begin, below whatever scrolls ahead of them. */
export function PinDropStart(): ReactNode {
  return <View dataSet={START_DATASET} />;
}

function PinDropOverlay({ session }: { session: PinDropSession }) {
  const text = useDeskbyText();
  const target = useSyncExternalStore(session.subscribe, session.getTarget, session.getTarget);
  const place = useMemo(
    () => (target ? { top: target.top, height: target.height } : null),
    [target],
  );
  const lineTop = target?.kind === "section" ? target.line : null;
  const linePlace = useMemo(() => (lineTop === null ? null : { top: lineTop - 1 }), [lineTop]);
  if (!target) return null;
  return (
    <>
      <View
        pointerEvents="none"
        testID="sidebar-pin-drop"
        dataSet={target.over ? OVER_DATASET : undefined}
        style={[
          styles.target,
          target.kind === "strip" && styles.strip,
          target.over && styles.over,
          place,
        ]}
      >
        {target.kind === "strip" ? (
          <>
            <ThemedPin size={14} uniProps={target.over ? accentColor : mutedColor} />
            <Text numberOfLines={1} style={[styles.label, target.over && styles.labelOver]}>
              {text("dropToPin")}
            </Text>
          </>
        ) : null}
      </View>
      {linePlace ? <View pointerEvents="none" style={[styles.line, linePlace]} /> : null}
    </>
  );
}

const OVER_DATASET = { over: "true" };

const styles = StyleSheet.create((theme) => ({
  area: {
    flex: 1,
    minHeight: 0,
  },
  target: {
    position: "absolute",
    left: theme.spacing[2],
    right: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: theme.colors.border,
  },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
    backgroundColor: theme.colors.surface2,
  },
  over: {
    borderStyle: "solid",
    borderColor: theme.colors.accentBright,
  },
  label: {
    flexShrink: 1,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  labelOver: {
    color: theme.colors.foreground,
  },
  line: {
    position: "absolute",
    left: theme.spacing[3],
    right: theme.spacing[3],
    height: 2,
    borderRadius: 1,
    backgroundColor: theme.colors.accentBright,
  },
}));
