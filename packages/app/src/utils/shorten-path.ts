/**
 * Shortens a file path by replacing the home directory prefix with ~.
 * Handles both macOS (/Users/username) and Linux (/home/username) paths.
 */
export function shortenPath(path: string | undefined | null): string {
  if (!path) {
    return "";
  }
  return path.replace(/^\/(?:Users|home)\/[^/]+/, "~");
}

/** Cuts the middle of a long path, keeping where it starts and the folder it names. */
export function fitPath(path: string, max: number): string {
  if (path.length <= max) return path;
  const sign = path.includes("\\") ? "\\" : "/";
  const parts = path.split(sign);
  const head = parts[0] || `${sign}${parts[1] ?? ""}`;
  const tail: string[] = [];
  for (const part of parts.slice(parts[0] ? 1 : 2).toReversed()) {
    const next = [head, "…", part, ...tail].join(sign);
    if (tail.length > 0 && next.length > max) break;
    tail.unshift(part);
  }
  return [head, "…", ...tail].join(sign);
}
