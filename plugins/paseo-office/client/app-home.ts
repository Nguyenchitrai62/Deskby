import type { AgentRef } from "@getpaseo/plugin/client";
import { useAgent, useAgents } from "@getpaseo/plugin/client";
import { useEffect } from "react";
import { officeApp } from "./app-update";
import { useOffice } from "./data";
import { isMain, useChats } from "./news";
import { useWork } from "./work-data";
import { tr } from "../shared/text.ts";

type ChatState = "asking" | "done" | "running" | "idle";
/** App Office vẽ màn chính và chấm đỏ ở thanh tab từ những gì báo ở đây; app Paseo gốc không có cửa này. */
const publish = (officeApp as { publish?(home: object): void } | undefined)?.publish;

/** Báo tên, số việc mới của từng tab và ba chat đáng mở lại nhất: cần mình trước, rồi vừa xong, rồi mới nhất. */
export function usePublishHome(hostId: string, news: number): void {
  const { needs, done, busy } = useChats();
  const all = useAgents({ where: isMain, orderBy: ["lastActivityAt", "desc"] });
  const office = useOffice(hostId, null).view.data;
  const jobs = useWork(hostId).view?.jobs ?? [];
  const keys = { asking: new Set(needs.map((r) => r.key)), done: new Set(done.map((r) => r.key)), running: new Set(busy.map((r) => r.key)) };
  const stateOf = (ref: AgentRef): ChatState => (keys.asking.has(ref.key) ? "asking" : keys.done.has(ref.key) ? "done" : keys.running.has(ref.key) ? "running" : "idle");
  const picked = [...new Map([...needs, ...done, ...all].map((ref) => [ref.key, ref])).values()].slice(0, 3);
  const titleOf = (a: { title?: string | null } | null) => a?.title?.trim() || tr`Chat chưa đặt tên`;
  const titles = [useAgent(picked[0] ?? "", titleOf), useAgent(picked[1] ?? "", titleOf), useAgent(picked[2] ?? "", titleOf)];
  const state = office?.state;
  const home = JSON.stringify({
    serverId: hostId,
    name: state?.me.name ?? "",
    chats: needs.length + done.length,
    rooms: (state?.inbox.length ?? 0) + (state?.asks?.length ?? 0) + (state?.rooms.filter((r) => r.unread > 0 && !office!.muted.includes(r.id)).length ?? 0),
    schedule: jobs.filter((j) => j.runs[0]?.status === "asking").length,
    news,
    projects: 0,
    recent: picked.map((ref, i) => ({ agentId: ref.id, title: titles[i] ?? tr`Chat chưa đặt tên`, state: stateOf(ref) })),
  });
  // Mới mở, chưa đọc xong dữ liệu phòng thì giữ những gì app nhớ từ lần trước, để khỏi nháy.
  const ready = office !== undefined;
  useEffect(() => { if (ready) publish?.(JSON.parse(home)); }, [home, ready]);
}
