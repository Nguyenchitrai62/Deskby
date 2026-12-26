import { useHosts } from "@/runtime/host-runtime";
import { useOfficeHomeStore, type OfficeHome } from "./home-store";

/** Dữ liệu màn chính, chỉ khi máy đã báo nó vẫn còn trong app. */
export function useOfficeHome(): OfficeHome | null {
  const home = useOfficeHomeStore((state) => state.home);
  const hosts = useHosts();
  return home && hosts.some((host) => host.serverId === home.serverId) ? home : null;
}
