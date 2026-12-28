import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

// Ai điều khiển được máy này từ app (kể cả điện thoại đã ghép) thì dùng được phòng.
const permissions = ["workspace.write"] as const;

export type AgentStatus = { state: "ready" | "busy" | "dead" | "off"; reason?: string; until?: number | null };
export type Attachment = { id: string; mime: string; name: string };
export type Member = { id: string; name: string; skills: string; agent: AgentStatus; webOnly?: boolean; online?: boolean };
export type RoomRow = { id: number; name: string; closed: boolean; unread: number; created: number; last: { id: number; role: string; memberId: string; text: string; name: string; created: number } | null };
export type InboxItem = { id: number; room_id: number; room: string; requester: string; text: string; status: "owner" | "dead"; situation: string | null; suggestion: string | null; plan?: number; reason: string | null };
export type OfficeState = { me: Member & { waiting: number; doneToday: number; runsToday: number; dailyLimit: number; admin?: boolean; sessions?: number }; members: Member[]; rooms: RoomRow[]; inbox: InboxItem[]; coordinator: boolean; url?: string | null; asks?: Ask[] };
/** Người đang xin vào một phòng của mình. */
export type Ask = { id: number; room_id: number; room: string; name: string; note: string; near: number; created: number };
/** lan: người cùng mạng thấy; public: ai cũng thấy; hidden: chỉ vào bằng link. Thấy rồi vẫn phải được duyệt. */
export type Visibility = "lan" | "public" | "hidden";
export type DirectoryRoom = { id: number; name: string; by: string; people: number; near: boolean; asked: boolean };
export type Message = { id: number; role: "human" | "agent" | "system"; member_id: string | null; name: string | null; text: string; created: number; pinned?: boolean; attachments?: Attachment[] };
export type Room = {
  id: number; name: string; closed: boolean; createdBy: string; readId: number; visibility?: Visibility;
  members: { id: string; agentJoined: boolean; onlyCalled: boolean; canInvite: boolean }[]; messages: Message[];
  pinned?: Message[];
  jobs: { id: number; owner_id: string; status: string }[];
};
export type LocalAgent = { on: boolean; status: "off" | "ready" | "working" | "offline" | "stopped"; engine: AgentEngine; repo: string; hidden: string[]; lessons: Lesson[]; mode: AgentMode; repos: string[]; works: Work[] };
/** Loại agent chạy trên máy chủ nhân cho phòng. */
export type AgentEngine = "claude" | "antigravity";
/** read: chỉ đọc và trả lời; ask: tìm ra lỗi thì xin chủ rồi mới sửa; fix: lỗi nhỏ sửa luôn trên nhánh riêng. */
export type AgentMode = "read" | "ask" | "fix";
/** Một bản sửa agent đã làm, nằm ở nhánh riêng trên máy, chờ chủ kiểm tra. */
export type Work = { jobId: number; repo: string; name: string; requester: string; summary: string; at: number; branch: string; dir: string; from: string; files: string[]; added: number; removed: number; big: boolean };
export type Lesson = { question: string; answer: string };
export type View = { status: "unset" | "connecting" | "online" | "offline" | "denied"; url: string; state: OfficeState | null; agent: LocalAgent; muted: number[]; reach: "machine" | "lan" | "all"; waiting: { room: string } | null };

export const getView = defineRpc({ name: "office.view", permissions, input: z.object({}), output: z.custom<View>() });
export const getRoom = defineRpc({ name: "office.room", permissions, input: z.object({ roomId: z.number() }), output: z.custom<Room>() });
export const searchRoom = defineRpc({ name: "office.search", permissions, input: z.object({ roomId: z.number(), q: z.string() }), output: z.custom<{ messages: Message[] }>() });
export const getRoomFile = defineRpc({ name: "office.file", permissions, input: z.object({ roomId: z.number(), fileId: z.string() }), output: z.object({ dataUrl: z.string() }) });

/** `link`: link mời, link riêng của mình, hoặc mã đăng nhập. */
export const connect = defineRpc({
  name: "office.connect", permissions,
  input: z.object({ link: z.string().trim().min(1), name: z.string().trim().max(60).default("") }),
  output: z.object({ roomId: z.number().nullable() }),
});

export const saveAgent = defineRpc({
  name: "office.agent", permissions,
  input: z.object({ on: z.boolean(), engine: z.enum(["claude", "antigravity"]).default("claude"), repo: z.string().trim(), hidden: z.array(z.string().trim().min(1)), mode: z.enum(["read", "ask", "fix"]).default("read"), repos: z.array(z.string().trim().min(1)).max(20).default([]) }),
  output: z.object({ ok: z.literal(true) }),
});

export const getDirectory = defineRpc({ name: "office.directory", permissions, input: z.object({}), output: z.custom<{ rooms: DirectoryRoom[] }>() });

const attachmentSchema = z.object({ id: z.string(), mime: z.string(), name: z.string() });

export const act = defineRpc({
  name: "office.act", permissions,
  input: z.discriminatedUnion("type", [
    z.object({ type: z.literal("post"), roomId: z.number(), text: z.string(), attachments: z.array(attachmentSchema).max(3).optional() }),
    z.object({ type: z.literal("uploadImage"), roomId: z.number(), data: z.string(), name: z.string().default("image.png") }),
    z.object({ type: z.literal("pin"), roomId: z.number(), messageId: z.number(), pinned: z.boolean() }),
    z.object({ type: z.literal("share"), roomId: z.number(), text: z.string() }),
    z.object({ type: z.literal("createRoom"), name: z.string(), visibility: z.enum(["lan", "public", "hidden"]).default("hidden") }),
    z.object({ type: z.literal("visibility"), roomId: z.number(), visibility: z.enum(["lan", "public", "hidden"]) }),
    z.object({ type: z.literal("askIn"), roomId: z.number(), room: z.string(), name: z.string().max(60), note: z.string().max(200) }),
    z.object({ type: z.literal("cancelAsk") }),
    z.object({ type: z.literal("answerAsk"), askId: z.number(), accept: z.boolean() }),
    z.object({ type: z.literal("endSessions") }),
    z.object({ type: z.literal("block"), memberId: z.string() }),
    z.object({ type: z.literal("deleteMember"), memberId: z.string() }),
    z.object({ type: z.literal("resetPassword"), memberId: z.string() }),
    z.object({ type: z.literal("deleteRoom"), roomId: z.number() }),
    z.object({ type: z.literal("agentJoined"), roomId: z.number(), joined: z.boolean() }),
    z.object({ type: z.literal("onlyCalled"), roomId: z.number(), onlyCalled: z.boolean() }),
    z.object({ type: z.literal("invite"), roomId: z.number(), once: z.boolean() }),
    z.object({ type: z.literal("revokeInvites"), roomId: z.number() }),
    z.object({ type: z.literal("canInvite"), roomId: z.number(), memberId: z.string(), allowed: z.boolean() }),
    z.object({ type: z.literal("remove"), roomId: z.number(), memberId: z.string() }),
    z.object({ type: z.literal("rename"), roomId: z.number(), name: z.string() }),
    z.object({ type: z.literal("renameMe"), name: z.string() }),
    z.object({ type: z.literal("closed"), roomId: z.number(), closed: z.boolean() }),
    z.object({ type: z.literal("read"), roomId: z.number(), messageId: z.number() }),
    z.object({ type: z.literal("mute"), roomId: z.number(), muted: z.boolean() }),
    z.object({ type: z.literal("forget"), index: z.number().int().min(0) }),
    z.object({ type: z.literal("wake") }),
    z.object({ type: z.literal("decide"), jobId: z.number(), action: z.enum(["approve", "reply", "instruct", "retry", "dismiss", "build"]), text: z.string().default(""), remember: z.boolean().default(false) }),
    z.object({ type: z.literal("openWork"), jobId: z.number() }),
    z.object({ type: z.literal("dropWork"), jobId: z.number() }),
  ]),
  output: z.object({ id: z.number().optional(), link: z.string().optional(), agentId: z.string().optional(), file: attachmentSchema.optional() }),
});

/** Báo có gì đó mới; màn hình tự tải lại phần đang mở. */
export const changes = defineSubscription({ name: "office.changes", permissions, input: z.object({}), event: z.object({ roomId: z.number().nullable() }) });
