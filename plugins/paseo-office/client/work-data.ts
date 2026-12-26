import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { getWork, workAct, workChanges } from "../shared/work";

/** Lịch chạy và các chat đang chờ hạn mức; tự cập nhật khi máy báo có thay đổi. */
export function useWork(hostId: string, places = false) {
  const client = useQueryClient();
  const fetchWork = useRpc(getWork);
  const call = useRpc(workAct);
  const view = useQuery({ queryKey: ["work", hostId, places], queryFn: () => fetchWork({ places }) });
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: ["work", hostId] }), [client, hostId]);
  const live = useSubscription(workChanges, {}, () => { void refresh(); });
  useEffect(() => { if (live.status === "live") void refresh(); }, [live.status, refresh]);
  const act = async (input: Parameters<typeof call>[0]) => { const result = await call(input); await refresh(); return result; };
  return { view: view.data, error: view.error, act };
}
