export type Reply = { label: string; text: string };

const clean = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
const plain = (s: string) => s.replace(/^[ \t]*[-*+][ \t]+/gm, "• ").replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim();
const OPTION = /^\s*(?:[-*]\s+)?(?:\*\*)?\s*(?:(?:cách|hướng|phương án|option|lựa chọn)\s+)?(\d|[A-D])\s*[.):]\s*(.+)$/i;

/** Agent hỏi lại ở cuối câu trả lời thì gợi ý vài câu đáp bấm là gửi. Không chắc là đang hỏi xin làm thì không gợi ý. */
export function suggestReplies(message: string): Reply[] {
  // Agent viết tiếng gì thì đáp tiếng đó.
  const viet = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(message);
  const lines = message.trim().split("\n").filter((l) => l.trim());
  const at = lines.findLastIndex((l) => l.includes("?"));
  // Câu hỏi nằm giữa bài thường là câu hỏi tu từ, chỉ tính câu ở gần cuối.
  if (at < 0 || lines.length - at > 7) return [];
  const question = clean(plain(lines[at])).split(/(?<=[.!?:])\s+/).filter((s) => s.includes("?")).at(-1) ?? "";

  if (/\b(cach|huong|phuong an|cai|lua chon|ban) nao\b|\bchon\b|\bwhich\b/.test(question)) {
    const options = new Map<string, string>();
    for (const line of lines.slice(Math.max(0, at - 14))) {
      const m = OPTION.exec(line);
      if (m) options.set(m[1].toUpperCase(), plain(m[2]));
    }
    if (options.size >= 2 && options.size <= 5) {
      return [
        ...[...options].map(([key, what]) => ({ label: `${key}. ${what.length > 28 ? `${what.slice(0, 27).trimEnd()}…` : what}`, text: `${viet ? "Chọn" : "Go with"} ${key}: ${what.slice(0, 160)}` })),
        viet ? { label: "Theo bạn đề xuất", text: "Làm theo hướng bạn thấy tốt nhất." } : { label: "Your pick", text: "Go with the option you think is best." },
      ];
    }
    return [];
  }
  if (lines.length - at > 3) return [];
  const asksToAct = /\b(minh|toi|em)\b.*\b(khong|nhe|chu|ha)\s*\?/.test(question) || /\b(want me to|should i|shall i|would you like me to|ok to|do you want me)\b/.test(question);
  if (!asksToAct) return [];
  return viet ? [{ label: "Làm đi", text: "Làm đi" }, { label: "Khoan, nói kĩ hơn", text: "Khoan làm. Giải thích kĩ hơn giúp tôi: vì sao cần, ảnh hưởng tới đâu." }] : [{ label: "Go ahead", text: "Go ahead" }, { label: "Wait, explain more", text: "Don't do it yet. Explain more: why it's needed and what it affects." }];
}

/** Ý chính của một câu trả lời dài: đoạn chữ đầu tiên, bỏ tiêu đề, bảng, mã và dấu markdown. */
export function gist(message: string, max = 260): string {
  const parts = message.replace(/```[\s\S]*?(```|$)/g, "").split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !/^(#{1,6}\s[^\n]*$|\||-{3,}$)/.test(p)).map(plain);
  let text = parts.shift() ?? plain(message);
  // Câu mở đầu ngắn hoặc kết bằng dấu hai chấm thì chưa nói được gì, lấy thêm đoạn sau.
  while (parts.length && (text.length < 60 || text.endsWith(":"))) text += ` ${parts.shift()}`;
  return text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, "")}…`;
}
