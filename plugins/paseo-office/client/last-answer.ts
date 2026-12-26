import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";

/** Câu trả lời cuối của một chat đã làm xong; chat đang chạy hoặc tin cuối là của người dùng thì trống. */
export function useLastAnswer(agent: PluginAgentSnapshot | null | undefined): string {
  const paseo = usePaseo();
  const resting = agent?.status === "idle" || agent?.status === "closed";
  const { data } = useQuery({
    queryKey: ["last-answer", agent?.hostId, agent?.id, agent?.lastActivityAt], enabled: !!agent && resting, staleTime: Infinity,
    queryFn: async () => {
      const { entries } = await paseo.agents.ref(agent!.ref).timeline.refetch({ direction: "tail", limit: 6, projection: "projected" });
      const last = entries.map((e) => e.item).filter((i) => i.type === "assistant_message" || i.type === "user_message").at(-1);
      return last?.type === "assistant_message" ? last.text : "";
    },
  });
  return resting ? (data ?? "") : "";
}
