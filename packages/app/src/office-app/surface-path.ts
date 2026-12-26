/** Đọc plugin và màn từ `/h/<máy>/plugin/<plugin>/<loại>/<màn>`. */
export function parsePluginSurfacePath(
  pathname: string,
): { pluginId: string; screenId: string } | null {
  const match = /^\/h\/[^/]+\/plugin\/([^/]+)\/(?:surface|sidebar)\/([^/?]+)/.exec(pathname);
  if (!match) return null;
  return { pluginId: decodeURIComponent(match[1]), screenId: decodeURIComponent(match[2]) };
}
