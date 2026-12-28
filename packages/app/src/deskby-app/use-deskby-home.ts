import { useHosts } from "@/runtime/host-runtime";
import { useDeskbyHomeStore, type DeskbyHome } from "./home-store";

/** Dữ liệu màn chính, chỉ khi máy đã báo nó vẫn còn trong app. */
export function useDeskbyHome(): DeskbyHome | null {
  const home = useDeskbyHomeStore((state) => state.home);
  const hosts = useHosts();
  return home && hosts.some((host) => host.serverId === home.serverId) ? home : null;
}
