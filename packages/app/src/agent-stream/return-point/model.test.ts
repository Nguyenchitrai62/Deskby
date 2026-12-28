import { describe, expect, it } from "vitest";
import type { StreamItem } from "@/types/stream";
import {
  findReturnTarget,
  hasPromptToJumpTo,
  justSent,
  latestPoint,
  previousPrompt,
  promptAbove,
  rowsAfterLastPrompt,
  type ReturnPoint,
} from "./model";

const row = (kind: string, anchorSeq: number, seq = anchorSeq, epoch = "e") =>
  ({
    kind,
    id: `${kind}-${anchorSeq}`,
    timelineCursor: { epoch, seq, anchorSeq },
  }) as unknown as StreamItem;
const seen = (seq: number, extra: Partial<ReturnPoint> = {}): ReturnPoint => ({
  epoch: "e",
  seq,
  leftAt: 0,
  ...extra,
});

describe("return point", () => {
  const chat = [
    row("user_message", 1),
    row("assistant_message", 2),
    row("user_message", 3),
    row("tool_call", 4),
    row("tool_call", 5),
    row("assistant_message", 6),
  ];

  it("giao việc rồi ẩn app: quay lại thấy đúng tin vừa giao", () => {
    expect(findReturnTarget(chat, seen(3))).toEqual({
      firstUnseenId: "tool_call-4",
      targetId: "user_message-3",
    });
    // Đã xem vài bước đầu nhưng chưa có câu trả lời nào: vẫn về tin đã giao.
    expect(findReturnTarget(chat, seen(5))?.targetId).toBe("user_message-3");
  });

  it("đã xem câu trả lời trước thì dừng ngay ở phần mới", () => {
    const more = [...chat, row("tool_call", 7), row("assistant_message", 8)];
    expect(findReturnTarget(more, seen(6))).toEqual({
      firstUnseenId: "tool_call-7",
      targetId: "tool_call-7",
    });
  });

  it("câu trả lời viết dở lúc rời đi, giờ dài thêm, vẫn là phần mới", () => {
    const grown = [row("user_message", 1), row("assistant_message", 2, 9)];
    expect(findReturnTarget(grown, seen(4))?.targetId).toBe("user_message-1");
  });

  it("mũi tên lên đi theo chỗ đang đọc, không theo lần nhảy cũ", () => {
    // Đang ở cuối: tin gần nhất phía trên; tin đó đã ở đầu màn hình thì lên tin cũ hơn.
    expect(promptAbove(chat, "assistant_message-6", null)).toBe("user_message-3");
    expect(promptAbove(chat, "user_message-3", null)).toBe("user_message-1");
    // Tự kéo lên giữa chat rồi bấm: không bị kéo ngược xuống tin mới nhất.
    expect(promptAbove(chat, "assistant_message-2", null)).toBe("user_message-1");
    // Vừa nhảy tới mà dòng sát trên còn lấp ló: vẫn đi tiếp lên.
    expect(promptAbove(chat, "assistant_message-6", "user_message-3")).toBe("user_message-1");
    expect(promptAbove(chat, "user_message-1", null)).toBeNull();
  });

  it("mũi tên lên hiện cả khi tin đã giao còn nằm ở phần chưa tải", () => {
    expect(hasPromptToJumpTo(chat, false)).toBe(true);
    expect(hasPromptToJumpTo(chat.slice(0, 2), true)).toBe(false);
    expect(hasPromptToJumpTo(chat.slice(3), true)).toBe(true);
    expect(hasPromptToJumpTo(chat.slice(3), false)).toBe(false);
  });

  it("không có gì mới, hoặc lịch sử đã thay, thì để yên", () => {
    expect(findReturnTarget(chat, seen(6))).toBeNull();
    expect(findReturnTarget(chat, seen(3, { epoch: "khác" }))).toBeNull();
  });

  it("đang đọc dở phía trên mà app bị tắt: mở lại đúng dòng đó", () => {
    expect(findReturnTarget(chat, seen(6, { reading: 2 }))).toEqual({
      firstUnseenId: null,
      targetId: "assistant_message-2",
    });
  });

  it("lượt rất dài: dừng ở phần mới, không lùi về tận tin đã giao", () => {
    const long = [
      row("user_message", 1),
      ...Array.from({ length: 100 }, (_, step) => row("tool_call", step + 2)),
    ];
    expect(findReturnTarget(long, seen(60))?.targetId).toBe("tool_call-61");
    expect(findReturnTarget(long, seen(5))?.targetId).toBe("user_message-1");
  });

  it("tin vừa gửi từ máy này thì không coi là phần mới lúc vắng mặt", () => {
    const local = { kind: "user_message", id: "vừa gửi" } as unknown as StreamItem;
    expect(justSent([...chat, local])).toBe(true);
    expect(justSent([...chat, row("user_message", 7)])).toBe(false);
    expect(justSent([])).toBe(false);
  });

  it("bấm nút lên thì lần lượt về các tin cũ hơn", () => {
    expect(previousPrompt(chat, null)).toBe("user_message-3");
    expect(previousPrompt(chat, "user_message-3")).toBe("user_message-1");
    expect(previousPrompt(chat, "user_message-1")).toBeNull();
    expect(rowsAfterLastPrompt(chat)).toBe(3);
    expect(latestPoint(chat)).toEqual({ epoch: "e", seq: 6 });
  });
});
