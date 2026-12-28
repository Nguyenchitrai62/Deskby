import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

const permissions = ["workspace.write"] as const;

export type ResumeWait = { title: string; at: number; exact: boolean; tries: number; since: number };

/** Khi nào chạy. `days`: 0 là Chủ nhật; rỗng là mọi ngày. */
export const ruleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("at"), hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59), days: z.array(z.number().int().min(0).max(6)) }),
  z.object({ type: z.literal("every"), minutes: z.number().int().min(5).max(7 * 24 * 60) }),
]);
export type Rule = z.infer<typeof ruleSchema>;

export type Run = { at: number; status: "running" | "waiting" | "done" | "quiet" | "failed" | "asking"; text: string; agentId: string | null; ms: number | null };
export type Job = {
  id: string; title: string; prompt: string; rule: Rule; enabled: boolean;
  /** Nơi làm và agent dùng, lấy theo một chat gần đây. */
  cwd: string; place: string; provider: string; modeId: string | null;
  /** Nối tiếp cùng một chat để nhớ lần trước, hay mỗi lần một chat mới. */
  sameChat: boolean; chatId: string | null;
  /** Chỉ báo khi có gì đáng chú ý. */
  quiet: boolean;
  nextAt: number | null; runs: Run[];
};
export type Place = { cwd: string; place: string; provider: string; modeId: string | null };
export type WorkView = { resume: { enabled: boolean; waiting: Record<string, ResumeWait> }; jobs: Job[]; places: Place[]; startup: { on: boolean } | null };

/** sha256 chỉ có ở bản cho máy tính; điện thoại thì Android tự soát chữ ký. */
export type AppUpdate = { build: number; size: number; notes: string; sha256?: string };
export type AppKind = "android" | "windows";
const kind = z.enum(["android", "windows"]).default("android");
export const getUpdate = defineRpc({ name: "app.update", permissions, input: z.object({ kind }), output: z.custom<{ latest: AppUpdate | null }>() });
export const getUpdatePart = defineRpc({ name: "app.part", permissions, input: z.object({ kind, build: z.number(), offset: z.number().int().min(0) }), output: z.object({ data: z.string(), next: z.number() }) });

/** Thông báo đẩy do máy tính soạn, nên máy cần biết điện thoại đang dùng tiếng gì. */
export const useLocale = defineRpc({ name: "app.locale", permissions, input: z.object({ locale: z.string().max(20) }), output: z.object({}) });

/** Giao diện người dùng đổi gần nhất, giữ ở máy tính để điện thoại và máy tính dùng chung. */
export const lookSchema = z.object({ theme: z.string().max(40), motion: z.boolean(), clarity: z.enum(["soft", "normal", "clear"]), intro: z.boolean(), at: z.number() });
export type Look = z.infer<typeof lookSchema>;
export const getLook = defineRpc({ name: "look.get", permissions, input: z.object({}), output: z.object({ look: lookSchema.nullable() }) });
export const saveLook = defineRpc({ name: "look.save", permissions, input: lookSchema, output: z.object({}) });
export const lookChanges = defineSubscription({ name: "look.changes", permissions, input: z.object({}), event: lookSchema });

/** Bỏ hẳn một chat khỏi Deskby. Phiên gốc của Claude, Codex vẫn còn nên nhập lại được. */
export const removeChat = defineRpc({ name: "chat.remove", permissions: ["workspace.write"], input: z.object({ agentId: z.string() }), output: z.object({}) });

/** `recent`: dự án có chat gần đây, chỉ có ở nơi bắt đầu. */
export type FolderView = { path: string; parent: string | null; folders: { name: string; path: string }[]; files: { name: string; path: string }[]; recent: string[] };
/** Xem folder trên máy tính để chọn, khỏi gõ đường dẫn. */
export const listFolder = defineRpc({ name: "folder.list", permissions, input: z.object({ path: z.string().max(2000), files: z.boolean().default(false) }), output: z.custom<FolderView>() });

export const getWork = defineRpc({ name: "work.view", permissions, input: z.object({ places: z.boolean().default(false) }), output: z.custom<WorkView>() });
export const jobInput = z.object({
  id: z.string().nullable(), title: z.string().trim().max(120), prompt: z.string().trim().min(1).max(20000), rule: ruleSchema,
  cwd: z.string().min(1), place: z.string(), provider: z.string().min(1), modeId: z.string().nullable(), sameChat: z.boolean(), quiet: z.boolean(),
});
export const workAct = defineRpc({
  name: "work.act", permissions,
  input: z.discriminatedUnion("type", [
    z.object({ type: z.literal("autoResume"), enabled: z.boolean() }),
    z.object({ type: z.literal("startup"), on: z.boolean() }),
    z.object({ type: z.literal("resumeNow"), agentId: z.string() }),
    z.object({ type: z.literal("resumeCancel"), agentId: z.string() }),
    z.object({ type: z.literal("saveJob"), job: jobInput }),
    z.object({ type: z.literal("enableJob"), id: z.string(), enabled: z.boolean() }),
    z.object({ type: z.literal("runJob"), id: z.string() }),
    z.object({ type: z.literal("deleteJob"), id: z.string() }),
  ]),
  output: z.object({ id: z.string().optional() }),
});
export const workChanges = defineSubscription({ name: "work.changes", permissions, input: z.object({}), event: z.object({ at: z.number() }) });
