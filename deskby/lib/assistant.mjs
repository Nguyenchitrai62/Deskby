// Trợ lí chạy ngay trên Office bằng khoá Gemini: ai vào phòng cũng có, không cần cài gì trên máy.
// Chỉ biết những gì chủ đã đưa vào phần tài liệu; việc quá tầm thì chuyển Claude trên máy hoặc chủ.
import { WEB_SCHEMA, buildPrompt, toResult } from "../../plugins/paseo-office/server/prompt.mjs";
import { maskSecrets } from "../../plugins/paseo-office/server/mask.mjs";

const URL_INTERACTIONS = "https://generativelanguage.googleapis.com/v1beta/interactions";
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

const textOf = (payload) => payload?.output_text
  ?? (payload?.steps ?? []).filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("");

export function createAssistant({ apiKey, fetchImpl = (...a) => fetch(...a), timeoutMs = 45000 } = {}) {
  if (!apiKey) return null;
  return {
    async answer(job, knowledge) {
      const { rules, task } = buildPrompt(job, { web: true, hasKnowledge: knowledge.length > 0 });
      const documents = knowledge.map((k) => `<tai_lieu ten=${JSON.stringify(k.name)}>\n${k.text}\n</tai_lieu>`).join("\n\n");
      let failure = { kind: "error", reason: "Gemini không trả lời" };
      for (const model of MODELS) {
        try {
          const res = await fetchImpl(URL_INTERACTIONS, {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify({
              model, store: false, system_instruction: rules, input: maskSecrets([documents, task].filter(Boolean).join("\n\n")),
              generation_config: { thinking_level: "low" },
              response_format: { type: "text", mime_type: "application/json", schema: WEB_SCHEMA },
            }),
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (!res.ok) {
            failure = res.status === 429 ? { kind: "error", error: "quota", reason: "Hết quota Gemini" }
              : [401, 403].includes(res.status) ? { kind: "error", error: "auth", reason: "Khoá Gemini không dùng được" }
                : { kind: "error", reason: `Gemini lỗi ${res.status}` };
            continue;
          }
          const result = toResult(JSON.parse(textOf(await res.json())));
          if (result.kind !== "error") return { ...result, text: maskSecrets(result.text) };
          failure = result;
        } catch (error) {
          console.warn(`Trợ lí Gemini (${model}): ${error.message}`);
        }
      }
      return failure;
    },
  };
}

/** Thử khoá trước khi lưu. Trả về lời báo lỗi, hoặc null nếu dùng được. */
export async function checkKey(apiKey, fetchImpl = (...a) => fetch(...a)) {
  if (!/^[\w.-]{20,200}$/.test(apiKey ?? "")) return "Khoá không đúng dạng, chép lại giúp nhé";
  try {
    const res = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": apiKey }, signal: AbortSignal.timeout(10000) });
    return res.ok ? null : "Google không nhận khoá này";
  } catch {
    return "Không gọi được Google, kiểm tra mạng rồi thử lại";
  }
}
