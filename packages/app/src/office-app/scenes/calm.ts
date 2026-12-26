import { parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import { resolveOfficePlace } from "../tabs";
import type { SceneClarity } from "./look-store";

const BY_CLARITY: Record<SceneClarity, number> = { soft: 0.16, normal: 0, clear: -0.16 };

/** Màn chính thì nhìn rõ cảnh, màn nhiều chữ thì cảnh lùi ra sau. */
export function sceneCalm(pathname: string, hasParams: boolean, clarity: SceneClarity): number {
  const place = resolveOfficePlace(pathname, hasParams);
  let calm = 0.8;
  if (pathname === "/new" || pathname === "/welcome" || pathname === "/") calm = 0.2;
  else if (parseHostWorkspaceRouteFromPathname(pathname)) calm = 0.72;
  else if (place?.root) calm = 0.38;
  return Math.min(0.94, Math.max(0, calm + BY_CLARITY[clarity]));
}
