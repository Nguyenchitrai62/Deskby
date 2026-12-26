// Agent giả theo chuẩn ACP: trả lời luôn, không gọi model nào. Câu có chữ "xoá" thì xin phép trước.
import { createInterface } from "node:readline";

const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
const waiting = new Map();
let nextId = 1000;
let sessions = 0;
const ask = (method, params) => new Promise((ok) => { const id = nextId++; waiting.set(id, ok); send({ id, method, params }); });
const update = (sessionId, body) => send({ method: "session/update", params: { sessionId, update: body } });

createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (!m.method) { waiting.get(m.id)?.(m.result ?? {}); waiting.delete(m.id); return; }
  const done = (result) => m.id !== undefined && send({ id: m.id, result });
  if (m.method === "initialize") return done({ protocolVersion: 1, agentCapabilities: { loadSession: false, promptCapabilities: {} }, agentInfo: { name: "agent-gia", version: "1" }, authMethods: [] });
  if (m.method === "session/new") return done({ sessionId: `gia-${process.pid}-${++sessions}` });
  if (m.method === "session/prompt") {
    const { sessionId, prompt } = m.params;
    const text = prompt.map((p) => p.text ?? "").join(" ");
    update(sessionId, { sessionUpdate: "tool_call", toolCallId: `doc-${nextId}`, title: "Đọc README.md", kind: "read", status: "completed", content: [] });
    // "300 bước": một lượt rất dài như agent làm việc hàng giờ, để đo tốc độ mở chat.
    const steps = Number(/(\d+) bước/.exec(text)?.[1] ?? 0);
    if (steps) {
      for (let i = 1; i <= steps; i++) {
        update(sessionId, { sessionUpdate: "tool_call", toolCallId: `b${i}-${nextId}`, title: `Chạy test số ${i}`, kind: "execute", status: "completed", content: [{ type: "content", content: { type: "text", text: `dòng kết quả ${i}\n`.repeat(20) } }] });
        if (i % 4 === 0) update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Bước ${i}: đã xem file \`src/file_${i}.py\`, **không lỗi**.\n\n- Ý thứ nhất của bước ${i}\n- Ý thứ hai, dài hơn một chút để giống câu trả lời thật\n\n` } });
        if (i % 25 === 0) await new Promise((ok) => { setTimeout(ok, 20); });
      }
      update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Kết luận: xong hết, mọi test đều đạt." } });
      // "đang chạy": nói xong vẫn giữ lượt mở, như agent còn làm tiếp.
      if (/đang chạy/i.test(text)) await new Promise((ok) => { setTimeout(ok, 30 * 60000); });
      return done({ stopReason: "end_turn" });
    }
    // Câu trả lời tiếng Anh cho ảnh ở README.
    if (/^Fix the sign-in/.test(text)) {
      update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Found it. The button moves because the error line pushes the form down.\n\n**Cause:** `SignInForm.tsx`, line 42: the message has no reserved space.\n\n- Tested on 3 screen sizes, all of them move\n- One line of CSS keeps the space\n- No other page uses this form\n\nDo you want me to fix it now?" } });
      return done({ stopReason: "end_turn" });
    }
    if (/thử hết hạn mức/i.test(text)) return send({ id: m.id, error: { code: -32000, message: "You've hit your session limit. Try again in 20 seconds" } });
    // "dài": trả lời dài sau vài giây, để thử việc rời chat rồi quay lại.
    if (/dài/i.test(text)) {
      await new Promise((ok) => { setTimeout(ok, 5000); });
      for (let i = 1; i <= 30; i++) {
        update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `### Phần ${i}\n\nĐoạn này nói về bước ${i} của việc được giao, kèm vài dòng giải thích để câu trả lời dài hơn một màn hình điện thoại.\n\n` } });
      }
      return done({ stopReason: "end_turn" });
    }
    if (/xoá/i.test(text)) {
      const r = await ask("session/request_permission", { sessionId, toolCall: { toolCallId: "x1", title: "Xoá file nhap.txt", kind: "delete", status: "pending" }, options: [{ optionId: "co", name: "Cho phép", kind: "allow_once" }, { optionId: "khong", name: "Từ chối", kind: "reject_once" }] });
      update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: r.outcome?.optionId === "co" ? "Đã xoá xong." : "Không xoá nữa." } });
      return done({ stopReason: "end_turn" });
    }
    update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Mình đã xem yêu cầu **${text.slice(0, 80)}**.\n\nKết quả:\n\n- Lỗi nằm ở bước gộp nét, file \`merge.py\` dòng 42.\n- Đã thử trên 3 trang, cả 3 đều đúng.\n\nBạn muốn mình sửa luôn không?` } });
    return done({ stopReason: "end_turn" });
  }
  if (m.id !== undefined) done({});
});
