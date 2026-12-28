import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useAppVisible } from "@/hooks/use-app-visible";
import { useStableEvent } from "@/hooks/use-stable-event";
import type { StreamItem } from "@/types/stream";
import type { NearBottom } from "../near-bottom";
import type { StreamViewportHandle } from "../strategy";
import {
  findReturnTarget,
  justSent,
  latestPoint,
  previousPrompt,
  promptAbove,
  type ReturnPoint,
} from "./model";
import { readReturnPoint, saveReturnPoint } from "./storage";

export { hasPromptToJumpTo } from "./model";

/** Vừa ẩn app một chút rồi quay lại thì để nguyên, đừng giật màn hình. */
const MIN_AWAY_MS = 10_000;
/** Phần mới tải về sau khi nối lại, nên đợi một lúc rồi mới thôi tìm. */
const WAIT_FOR_NEWS_MS = 15_000;
/** Ngay lúc quay lại thì vị trí cuộn chưa nói lên ý người dùng; sau đó mới coi là họ tự kéo đi. */
const SETTLE_MS = 3_000;
const JUMP_FRAMES = 90;
/** Nhảy xong chừng này thì danh sách đã đứng yên, lúc đó mới ghi lại đang đọc dòng nào. */
const LANDED_MS = 500;
/** Tin trước đó có thể nằm sau một lượt rất dài; tải quá chừng này trang mà chưa thấy thì thôi. */
const MAX_PAGES = 8;

export interface UnseenMarker {
  set: (itemId: string | null) => void;
  get: () => string | null;
  subscribe: (listener: () => void) => () => void;
}

function createUnseenMarker(): UnseenMarker {
  let value: string | null = null;
  const listeners = new Set<() => void>();
  return {
    set: (next) => {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Vạch "Mới từ lúc bạn rời đi", chỉ hiện trên dòng đầu tiên chưa xem. */
export function UnseenDivider({ marker, itemId }: { marker: UnseenMarker; itemId: string }) {
  const { t } = useTranslation();
  const shown = useSyncExternalStore(
    marker.subscribe,
    () => marker.get() === itemId,
    () => false,
  );
  if (!shown) return null;
  return (
    <View style={styles.divider} testID="unseen-divider">
      <View style={styles.line} />
      <Text style={styles.label}>{t("agentStream.newSinceAway")}</Text>
      <View style={styles.line} />
    </View>
  );
}

/**
 * Rời chat thì nhớ đã xem tới đâu; quay lại mà có phần mới thì đưa về đúng việc vừa giao, thay vì
 * nằm ở cuối câu trả lời.
 */
export function useReturnPoint(input: {
  chatKey: string;
  items: readonly StreamItem[];
  ready: boolean;
  nearBottom: NearBottom;
  viewportRef: RefObject<StreamViewportHandle | null>;
  /** Chat dài chỉ hiện phần cuối; dòng cần tới mà chưa hiện thì mở thêm lịch sử tới đó. */
  reveal: (itemId: string) => boolean;
  /** Phần cũ còn nằm ở máy chạy agent. */
  hasOlder: boolean;
  loadOlder: () => Promise<boolean>;
}): { marker: UnseenMarker; jumpToPreviousPrompt: () => void; isSearching: boolean } {
  const { chatKey, items, ready, nearBottom, viewportRef, reveal, hasOlder, loadOlder } = input;
  const panelActive = useRetainedPanelActive();
  const appVisible = useAppVisible();
  const visible = panelActive && appVisible;
  const [marker] = useState(createUnseenMarker);
  const waiting = useRef<{ seen: ReturnPoint; since: number } | null>(null);
  // Khung chat này còn sống suốt lúc vắng mặt: đang đọc dở chỗ nào thì vẫn ở chỗ đó.
  const keptAlive = useRef(false);
  const frame = useRef<number | null>(null);
  // `reading`: dòng ở đầu màn hình sau khi nhảy xong; undefined là chưa đứng yên.
  const jumped = useRef<{ id: string; reading: string | null | undefined } | null>(null);
  const landed = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelJump = useStableEvent(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  });
  // Danh sách có thể chưa xếp xong dòng; thử lại từng khung hình cho tới khi nhảy được.
  const jump = useStableEvent((itemId: string) => {
    cancelJump();
    reveal(itemId);
    let left = JUMP_FRAMES;
    const attempt = () => {
      frame.current = null;
      if (viewportRef.current?.scrollToMessage?.(itemId) !== false) return;
      left -= 1;
      if (left > 0) frame.current = requestAnimationFrame(attempt);
    };
    frame.current = requestAnimationFrame(attempt);
  });

  const tryReturn = useStableEvent(() => {
    const pending = waiting.current;
    if (!pending || !visible || !ready) return;
    // Người dùng đã tự kéo đi chỗ khác, hoặc chờ quá lâu: thôi.
    const keepsPlace = keptAlive.current && pending.seen.reading !== undefined;
    const waited = Date.now() - pending.since;
    if (waited > WAIT_FOR_NEWS_MS || (waited > SETTLE_MS && !keepsPlace && !nearBottom.get())) {
      waiting.current = null;
      return;
    }
    const target = findReturnTarget(items, pending.seen);
    if (!target) return;
    waiting.current = null;
    marker.set(target.firstUnseenId);
    if (keepsPlace) return;
    jump(target.targetId);
  });

  const leave = useStableEvent(() => {
    waiting.current = null;
    keptAlive.current = true;
    cancelJump();
    marker.set(null);
    const latest = latestPoint(items);
    if (!latest) return;
    const readingId = nearBottom.get() ? null : viewportRef.current?.getReadingRowId?.();
    const reading = readingId
      ? items.find((item) => item.id === readingId)?.timelineCursor?.anchorSeq
      : undefined;
    saveReturnPoint(chatKey, {
      ...latest,
      leftAt: Date.now(),
      ...(reading === undefined ? {} : { reading }),
    });
  });

  useEffect(() => {
    if (!visible) return;
    let left = false;
    const comeBack = async () => {
      const seen = await readReturnPoint(chatKey);
      if (left || !seen || Date.now() - seen.leftAt < MIN_AWAY_MS) return;
      waiting.current = { seen, since: Date.now() };
      tryReturn();
    };
    void comeBack();
    return () => {
      left = true;
      leave();
    };
  }, [chatKey, leave, tryReturn, visible]);

  useEffect(() => {
    tryReturn();
  }, [items, ready, tryReturn]);

  // Gửi tin mới nghĩa là đã xem xong phần trước, và mọi thứ tới sau đó không còn là "lúc vắng mặt".
  const sent = justSent(items);
  useEffect(() => {
    if (!sent) return;
    waiting.current = null;
    cancelJump();
    marker.set(null);
  }, [cancelJump, marker, sent]);
  const lastPromptId = previousPrompt(items, null);
  const knownPromptId = useRef(lastPromptId);
  useEffect(() => {
    if (knownPromptId.current !== lastPromptId && waiting.current === null && nearBottom.get()) {
      marker.set(null);
    }
    knownPromptId.current = lastPromptId;
  }, [lastPromptId, marker, nearBottom]);

  useEffect(
    () => () => {
      if (landed.current !== null) clearTimeout(landed.current);
    },
    [],
  );

  // Phía trên chưa tải về: tải từng trang cho tới khi gặp một tin người dùng rồi nhảy tới.
  const [searching, setSearching] = useState<{ from: string; pages: number } | null>(null);
  const lookFurther = useStableEvent(async (search: { from: string; pages: number }) => {
    const found = promptAbove(items, search.from, null);
    if (found) goTo(found);
    const isLost = !items.some((item) => item.id === search.from);
    if (found || isLost || !hasOlder || search.pages >= MAX_PAGES) {
      setSearching(null);
      return;
    }
    const loaded = await loadOlder().catch(() => false);
    setSearching((now) => {
      if (now !== search) return now;
      return loaded ? { from: search.from, pages: search.pages + 1 } : null;
    });
  });
  useEffect(() => {
    if (!searching) return;
    // Trang vừa tải cần một nhịp để vào danh sách.
    const timer = setTimeout(() => void lookFurther(searching), searching.pages ? 60 : 0);
    return () => clearTimeout(timer);
  }, [lookFurther, searching]);

  const jumpToPreviousPrompt = useStableEvent(() => {
    const viewport = viewportRef.current;
    viewport?.interruptScroll?.();
    const reading = viewport?.getReadingRowId?.() ?? null;
    const last = jumped.current;
    const stillThere = last && (last.reading === undefined || last.reading === reading);
    const next = promptAbove(items, reading, stillThere ? last.id : null);
    viewport?.playJump?.("up");
    if (next) goTo(next);
    else if (hasOlder && !searching) {
      const from = (stillThere ? last.id : reading) ?? items[0]?.id;
      if (from) setSearching({ from, pages: 0 });
    }
  });

  const goTo = useStableEvent((next: string) => {
    waiting.current = null;
    const now: { id: string; reading: string | null | undefined } = {
      id: next,
      reading: undefined,
    };
    jumped.current = now;
    if (landed.current !== null) clearTimeout(landed.current);
    landed.current = setTimeout(() => {
      now.reading = viewportRef.current?.getReadingRowId?.() ?? null;
    }, LANDED_MS);
    jump(next);
  });

  return { marker, jumpToPreviousPrompt, isSearching: searching !== null };
}

const styles = StyleSheet.create((theme) => ({
  divider: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingVertical: theme.spacing[3],
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: theme.colors.statusSuccess,
  },
  label: {
    color: theme.colors.statusSuccess,
    fontSize: theme.fontSize.sm,
  },
}));
