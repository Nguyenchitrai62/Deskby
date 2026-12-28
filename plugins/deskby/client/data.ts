import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { act, changes, getRoom, getView } from "../shared/deskby";

export type Action = Parameters<ReturnType<typeof useRpc<typeof act["input"], typeof act["output"]>>>[0];
export type Send = (input: Action) => Promise<{ id?: number; link?: string; links?: string[]; code?: string; sameName?: string; agentId?: string; file?: { id: string; mime: string; name: string } }>;

/** Dữ liệu phòng của một máy; tự tải lại mỗi khi server Deskby báo có gì mới. */
export function useDeskby(hostId: string, roomId: number | null) {
  const client = useQueryClient();
  const fetchView = useRpc(getView);
  const fetchRoom = useRpc(getRoom);
  const call = useRpc(act);
  const view = useQuery({ queryKey: ["deskby", hostId, "view"], queryFn: () => fetchView({}) });
  const room = useQuery({ queryKey: ["deskby", hostId, "room", roomId], queryFn: () => fetchRoom({ roomId: roomId! }), enabled: roomId !== null && !!view.data?.state, retry: false });
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: ["deskby", hostId] }), [client, hostId]);
  const live = useSubscription(changes, {}, (event) => {
    void client.invalidateQueries({ queryKey: ["deskby", hostId, "view"] });
    if (event.roomId === null || event.roomId === roomId) void client.invalidateQueries({ queryKey: ["deskby", hostId, "room", roomId] });
  });
  // Vừa nối lại (điện thoại mở khoá, đổi mạng) thì tải lại, vì tin lúc mất nối không được gửi bù.
  useEffect(() => { if (live.status === "live") void refresh(); }, [live.status, refresh]);
  // Chờ dữ liệu mới về rồi mới xong, để tin vừa gửi không nháy mất rồi hiện lại.
  // Riêng khi xoá phòng hoặc rời phòng, bỏ ngay cache phòng đó để tránh gọi lại phòng đã mất (404) gây treo.
  const send: Send = async (input) => {
    const result = await call(input);
    if (input.type === "read" || input.type === "uploadImage") return result;
    if (input.type === "deleteRoom" || (input.type === "remove" && input.memberId === view.data?.state?.me.id)) {
      client.removeQueries({ queryKey: ["deskby", hostId, "room", input.roomId] });
      await client.invalidateQueries({ queryKey: ["deskby", hostId, "view"] });
      return result;
    }
    await refresh();
    return result;
  };
  return { view, room, live: live.status === "live", refresh, send };
}
