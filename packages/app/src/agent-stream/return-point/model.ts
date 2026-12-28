import type { StreamItem } from "@/types/stream";

/** Chỗ người dùng đã xem tới khi rời chat. `reading`: đang đọc dở một dòng ở phía trên, không ở cuối. */
export interface ReturnPoint {
  epoch: string;
  seq: number;
  reading?: number;
  leftAt: number;
}

export interface ReturnTarget {
  /** Dòng đầu tiên chưa xem, nơi đặt vạch "mới từ lúc bạn rời đi". */
  firstUnseenId: string | null;
  /** Dòng đưa lên đầu màn hình. */
  targetId: string;
}

export function latestPoint(
  items: readonly StreamItem[],
): Pick<ReturnPoint, "epoch" | "seq"> | null {
  let latest: Pick<ReturnPoint, "epoch" | "seq"> | null = null;
  for (const item of items) {
    const cursor = item.timelineCursor;
    if (!cursor) continue;
    if (!latest || latest.epoch !== cursor.epoch || cursor.seq > latest.seq) {
      latest = { epoch: cursor.epoch, seq: cursor.seq };
    }
  }
  return latest;
}

/** Câu trả lời đang viết dở lúc rời đi vẫn tính là chưa xem, vì nó dài thêm trong cùng một dòng. */
function isUnseen(item: StreamItem, seen: ReturnPoint): boolean {
  const cursor = item.timelineCursor;
  if (!cursor || cursor.epoch !== seen.epoch) return false;
  return (
    cursor.anchorSeq > seen.seq || (item.kind === "assistant_message" && cursor.seq > seen.seq)
  );
}

/** Tin đã giao ở xa hơn chừng này dòng thì không lùi về nữa: lượt dài, phần mới mới là thứ cần xem. */
const MAX_ROWS_BACK = 15;

/**
 * Phần mới bắt đầu ở đâu, và nên dừng ở dòng nào. Từ phần mới lùi về tin người dùng vừa giao, để thấy
 * cả việc đã giao lẫn câu trả lời; nếu trước đó đã xem một câu trả lời thì dừng ngay ở phần mới.
 */
export function findReturnTarget(
  items: readonly StreamItem[],
  seen: ReturnPoint,
): ReturnTarget | null {
  const first = items.findIndex((item) => isUnseen(item, seen));
  if (seen.reading !== undefined) {
    const reading = items.find(
      (item) =>
        item.timelineCursor?.epoch === seen.epoch && item.timelineCursor.anchorSeq === seen.reading,
    );
    if (reading) return { firstUnseenId: items[first]?.id ?? null, targetId: reading.id };
  }
  if (first < 0) return null;
  const firstUnseenId = items[first].id;
  for (let index = first; index >= Math.max(0, first - MAX_ROWS_BACK); index -= 1) {
    const item = items[index];
    if (item.kind === "user_message") return { firstUnseenId, targetId: item.id };
    if (index < first && item.kind === "assistant_message") break;
  }
  return { firstUnseenId, targetId: firstUnseenId };
}

/** Người dùng vừa gửi tin từ chính máy này: tin đó nằm cuối và chưa được máy chủ ghi số thứ tự. */
export function justSent(items: readonly StreamItem[]): boolean {
  const last = items.at(-1);
  return last?.kind === "user_message" && !last.timelineCursor;
}

/** Tin người dùng ở ngay trên `fromId`; không có `fromId` thì là tin gần nhất. */
export function previousPrompt(items: readonly StreamItem[], fromId: string | null): string | null {
  const from = fromId === null ? items.length : items.findIndex((item) => item.id === fromId);
  for (let index = (from < 0 ? items.length : from) - 1; index >= 0; index -= 1) {
    if (items[index].kind === "user_message") return items[index].id;
  }
  return null;
}

/**
 * Tin để mũi tên lên nhảy tới: tin gần nhất nằm phía trên chỗ đang đọc. `jumped`: tin vừa nhảy tới mà
 * màn hình vẫn đứng yên ở đó, thì đi tiếp lên tin cũ hơn.
 */
export function promptAbove(
  items: readonly StreamItem[],
  readingId: string | null,
  jumped: string | null,
): string | null {
  return previousPrompt(items, jumped ?? readingId);
}

/** Số dòng sau tin gần nhất của người dùng: ít thì tin đó còn trên màn hình, chưa cần nút nhảy. */
export function rowsAfterLastPrompt(items: readonly StreamItem[]): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (items[index].kind === "user_message") return items.length - 1 - index;
  }
  return 0;
}

/** Ít dòng hơn thế thì tin đã giao còn nằm trên màn hình. */
const MIN_ROWS_FOR_PROMPT_JUMP = 2;

/** Có nên hiện mũi tên lên. Một lượt dài hơn cả phần đã tải thì tin đã giao nằm ở phần cũ, vẫn hiện. */
export function hasPromptToJumpTo(items: readonly StreamItem[], hasOlder: boolean): boolean {
  if (rowsAfterLastPrompt(items) >= MIN_ROWS_FOR_PROMPT_JUMP) return true;
  return hasOlder && items.length > 0 && previousPrompt(items, null) === null;
}
