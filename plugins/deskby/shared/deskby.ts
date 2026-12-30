import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

// Ai điều khiển được máy này từ app (kể cả điện thoại đã ghép) thì dùng được phòng.
const permissions = ["workspace.write"] as const;

export type AgentStatus = { state: "ready" | "busy" | "dead" | "off"; reason?: string; until?: number | null };
export type Attachment = { id: string; mime: string; name: string };
export type Member = { id: string; name: string; skills: string; agent: AgentStatus; webOnly?: boolean; online?: boolean };
/** open: vào luôn; ask: admin duyệt; hidden: chỉ vào bằng link mời. */
export type Visibility = "open" | "ask" | "hidden";
export type RoomRow = { id: number; name: string; closed: boolean; kind: Visibility; admin: boolean; agentJoined: boolean; muted: boolean; unread: number; created: number; last: { id: number; role: string; memberId: string; text: string; name: string; created: number } | null };
export type InboxItem = { id: number; room_id: number; room: string; requester: string; text: string; status: "owner" | "dead"; situation: string | null; suggestion: string | null; plan?: number; reason: string | null };
export type DeskbyState = { me: Member & { waiting: number; doneToday: number; runsToday: number; dailyLimit: number; admin?: boolean; sessions?: number; tag: string; locked: boolean; maxDevices: number }; members: Member[]; rooms: RoomRow[]; inbox: InboxItem[]; coordinator: boolean; url?: string | null; asks?: Ask[]; links?: DeviceRequest[] };
/** Người đang xin vào một phòng mình làm admin. */
export type Ask = { id: number; room_id: number; room: string; name: string; note: string; created: number };
export type DirectoryRoom = { id: number; name: string; by: string; people: number; kind: "open" | "ask"; asked: boolean };
/** Máy khác đang xin dùng tài khoản này. `merge`: máy đó có tài khoản riêng đã ở trong phòng, đồng ý là gộp. */
export type DeviceRequest = { id: number; label: string; app: boolean; merge: { name: string; rooms: number; keep: string } | null };
export type Device = { id: string; label: string; app: boolean; created: number; seen: number; current: boolean };
/** Thứ người dùng vừa nhập ở ô máy chủ: địa chỉ, link mời, link thêm thiết bị, hay link riêng. */
export type Found =
  | { kind: "server"; url: string; password: boolean }
  | { kind: "reconnected"; url: string; name: string; rooms: number }
  | { kind: "invite"; url: string; link: string; room: string; by: string; inside: boolean }
  | { kind: "device"; url: string; code: string; look: DeviceLook }
  | { kind: "personal"; url: string; link: string };
export type DeviceLook = { name: string; tag: string; rooms: number; merge: boolean; mine: { name: string; tag: string; rooms: number } | null };
export type Invite = { id: string; created: number; expires: number; usedAt: number | null; usedBy: string | null };
export type Message = { id: number; role: "human" | "agent" | "system"; member_id: string | null; name: string | null; text: string; created: number; pinned?: boolean; deleted?: boolean; attachments?: Attachment[] };
export type Room = {
  id: number; name: string; closed: boolean; createdBy: string; readId: number; visibility: Visibility; admin: boolean; fromJoin: boolean; link: string | null;
  agentJoined: boolean; agentHint: boolean; muted: boolean;
  members: { id: string; name: string; agentJoined: boolean; onlyCalled: boolean; admin: boolean }[]; messages: Message[];
  invites?: Invite[]; bans?: { id: string; name: string; created: number }[];
  pinned?: Message[];
  jobs: { id: number; owner_id: string; status: string }[];
};
export type LocalAgent = { on: boolean; status: "off" | "ready" | "working" | "offline" | "stopped"; engine: AgentEngine; repo: string; hidden: string[]; lessons: Lesson[]; mode: AgentMode; repos: string[]; access: AgentAccess; hosts: string[]; mcps: string[]; domains: string[]; works: Work[] };
/** Loại agent chạy trên máy chủ nhân cho phòng. */
export type AgentEngine = "claude" | "antigravity";
/** read: chỉ đọc và trả lời; ask: tìm ra lỗi thì xin chủ rồi mới sửa; fix: lỗi nhỏ sửa luôn trên nhánh riêng. */
export type AgentMode = "read" | "ask" | "fix";
/** folder: chỉ đọc folder tri thức; machine: tự xem trên máy và các máy ssh được phép, folder tri thức chỉ để hướng dẫn. */
export type AgentAccess = "folder" | "machine";
export type RunStep = { at: number; id?: string; tool?: string; text: string; output?: string; failed?: boolean };
/** Một lượt agent chạy cho một yêu cầu trong phòng. `count`: số lần dùng công cụ. */
export type AgentRun = { id: string; room: string; requester: string; text: string; at: number; ms: number | null; status: "running" | "done" | "owner" | "failed"; engine: string; machine: boolean; count: number; answer: string; steps: RunStep[] };
/** Một bản sửa agent đã làm, nằm ở nhánh riêng trên máy, chờ chủ kiểm tra. */
export type Work = { jobId: number; repo: string; name: string; requester: string; summary: string; at: number; branch: string; dir: string; from: string; files: string[]; added: number; removed: number; big: boolean };
export type Lesson = { question: string; answer: string };
export type View = { status: "unset" | "connecting" | "online" | "offline" | "denied"; url: string; state: DeskbyState | null; agent: LocalAgent; muted: number[]; reach: "machine" | "lan" | "all"; claiming: { name: string } | null };

export const getView = defineRpc({ name: "deskby.view", permissions, input: z.object({}), output: z.custom<View>() });
export const getRoom = defineRpc({ name: "deskby.room", permissions, input: z.object({ roomId: z.number() }), output: z.custom<Room>() });
export const searchRoom = defineRpc({ name: "deskby.search", permissions, input: z.object({ roomId: z.number(), q: z.string() }), output: z.custom<{ messages: Message[] }>() });
export const getRoomFile = defineRpc({ name: "deskby.file", permissions, input: z.object({ roomId: z.number(), fileId: z.string() }), output: z.object({ dataUrl: z.string() }) });

/** Xem thứ vừa nhập là gì, và có đúng là máy chủ Deskby không. Chưa đổi gì trên máy này. */
export const checkServer = defineRpc({ name: "deskby.check", permissions, input: z.object({ text: z.string().trim().min(1) }), output: z.custom<Found>() });

/** Tài khoản mới trên máy chủ: chỉ cần tên, thêm mật khẩu máy chủ nếu nơi đó có đặt. */
export const register = defineRpc({ name: "deskby.register", permissions, input: z.object({ url: z.string(), name: z.string().trim().max(60), password: z.string().default("") }), output: z.object({ ok: z.literal(true) }) });

/** `link`: link mời hoặc link riêng của mình. `sameName`: phòng có người trùng tên, hỏi người dùng rồi gọi lại. */
export const connect = defineRpc({
  name: "deskby.connect", permissions,
  input: z.object({ link: z.string().trim().min(1), name: z.string().trim().max(60).default(""), keepName: z.boolean().default(false) }),
  output: z.object({ roomId: z.number().nullable(), sameName: z.string().optional() }),
});

/** Dùng tài khoản đang có ở máy khác: nhập mã, rồi chờ máy kia đồng ý. */
export const claimDevice = defineRpc({ name: "deskby.claim", permissions, input: z.object({ url: z.string(), code: z.string(), keep: z.enum(["mine", "theirs"]).default("theirs"), name: z.string() }), output: z.object({ ok: z.literal(true) }) });
export const getDevices = defineRpc({ name: "deskby.devices", permissions, input: z.object({}), output: z.custom<{ devices: Device[] }>() });

export const saveAgent = defineRpc({
  name: "deskby.agent", permissions,
  input: z.object({ on: z.boolean(), engine: z.enum(["claude", "antigravity"]).default("claude"), repo: z.string().trim(), hidden: z.array(z.string().trim().min(1)), mode: z.enum(["read", "ask", "fix"]).default("read"), repos: z.array(z.string().trim().min(1)).max(20).default([]), access: z.enum(["folder", "machine"]).default("folder"), hosts: z.array(z.string().trim().regex(/^[\w.@-]+$/)).max(40).default([]), mcps: z.array(z.string().trim().regex(/^[\w.-]+$/)).max(40).default([]), domains: z.array(z.string().trim().min(1).max(120)).max(40).default([]) }),
  output: z.object({ ok: z.literal(true) }),
});

/** Nhật ký agent của mình, chỉ có trên máy này. */
export const getRuns = defineRpc({ name: "deskby.runs", permissions, input: z.object({}), output: z.custom<{ runs: Omit<AgentRun, "steps">[] }>() });
export const getRun = defineRpc({ name: "deskby.run", permissions, input: z.object({ id: z.string() }), output: z.custom<{ run: AgentRun | null }>() });
/** Các máy đã khai trong cấu hình ssh của máy này. */
export const getSshHosts = defineRpc({ name: "deskby.ssh", permissions, input: z.object({}), output: z.object({ hosts: z.array(z.string()) }) });
/** Tên các MCP sẵn có trên máy (chỉ trả tên, không trả khoá). */
export const getMcps = defineRpc({ name: "deskby.mcps", permissions, input: z.object({}), output: z.object({ mcps: z.array(z.string()) }) });

export const getDirectory = defineRpc({ name: "deskby.directory", permissions, input: z.object({}), output: z.custom<{ rooms: DirectoryRoom[] }>() });

const attachmentSchema = z.object({ id: z.string(), mime: z.string(), name: z.string() });

export const act = defineRpc({
  name: "deskby.act", permissions,
  input: z.discriminatedUnion("type", [
    z.object({ type: z.literal("post"), roomId: z.number(), text: z.string(), attachments: z.array(attachmentSchema).max(3).optional() }),
    z.object({ type: z.literal("uploadImage"), roomId: z.number(), data: z.string(), name: z.string().default("image.png") }),
    z.object({ type: z.literal("pin"), roomId: z.number(), messageId: z.number(), pinned: z.boolean() }),
    z.object({ type: z.literal("share"), roomId: z.number(), text: z.string() }),
    z.object({ type: z.literal("createRoom"), name: z.string(), visibility: z.enum(["open", "ask", "hidden"]).default("ask") }),
    z.object({ type: z.literal("visibility"), roomId: z.number(), visibility: z.enum(["open", "ask", "hidden"]) }),
    z.object({ type: z.literal("fromJoin"), roomId: z.number(), fromJoin: z.boolean() }),
    z.object({ type: z.literal("join"), roomId: z.number(), keepName: z.boolean().default(false) }),
    z.object({ type: z.literal("askIn"), roomId: z.number(), note: z.string().max(200), keepName: z.boolean().default(false) }),
    z.object({ type: z.literal("cancelAsk"), roomId: z.number() }),
    z.object({ type: z.literal("unlock"), password: z.string() }),
    z.object({ type: z.literal("roomAdmin"), roomId: z.number(), memberId: z.string(), admin: z.boolean() }),
    z.object({ type: z.literal("unban"), roomId: z.number(), memberId: z.string() }),
    z.object({ type: z.literal("deleteMessage"), roomId: z.number(), messageId: z.number() }),
    z.object({ type: z.literal("deviceCode") }),
    z.object({ type: z.literal("removeDevice"), deviceId: z.string() }),
    z.object({ type: z.literal("answerDevice"), requestId: z.number(), accept: z.boolean() }),
    z.object({ type: z.literal("cancelClaim") }),
    z.object({ type: z.literal("reconnect") }),
    z.object({ type: z.literal("leaveServer") }),
    z.object({ type: z.literal("answerAsk"), askId: z.number(), accept: z.boolean() }),
    z.object({ type: z.literal("block"), memberId: z.string() }),
    z.object({ type: z.literal("deleteMember"), memberId: z.string() }),
    z.object({ type: z.literal("resetPassword"), memberId: z.string() }),
    z.object({ type: z.literal("deleteRoom"), roomId: z.number() }),
    z.object({ type: z.literal("agentJoined"), roomId: z.number(), joined: z.boolean() }),
    z.object({ type: z.literal("onlyCalled"), roomId: z.number(), onlyCalled: z.boolean() }),
    z.object({ type: z.literal("invite"), roomId: z.number(), count: z.number().int().min(1).max(20) }),
    z.object({ type: z.literal("revokeInvites"), roomId: z.number(), inviteId: z.string().optional() }),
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
  output: z.object({ id: z.number().optional(), link: z.string().optional(), links: z.array(z.string()).optional(), code: z.string().optional(), sameName: z.string().optional(), agentId: z.string().optional(), file: attachmentSchema.optional() }),
});

/** Báo có gì đó mới; màn hình tự tải lại phần đang mở. */
export const changes = defineSubscription({ name: "deskby.changes", permissions, input: z.object({}), event: z.object({ roomId: z.number().nullable() }) });
