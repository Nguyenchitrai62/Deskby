import { access, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { FolderView } from "../shared/work.ts";

/** "Copy as path" của Windows bọc đường dẫn trong ngoặc kép, dán vào phải dùng được luôn. */
export const cleanPath = (text: string) => text.trim().replace(/^["']|["']$/g, "").trim();

/** Mục cần giấu ghi theo folder tri thức; dán đường dẫn đầy đủ cũng hiểu. */
export function insidePath(root: string, text: string): string {
  const path = cleanPath(text);
  const inside = isAbsolute(path) ? relative(root, path) : path;
  return (inside.startsWith("..") || isAbsolute(inside) ? path : inside).replace(/\\/g, "/");
}

const MAX = 500;
const SKIP = /^[.$]|^(node_modules|System Volume Information|__pycache__)$/;
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "vi", { numeric: true });

/** Ổ đĩa mạng đã mất nối có thể treo rất lâu, nên chỉ đợi một giây. */
const opens = (path: string) => Promise.race([access(path).then(() => true, () => false), new Promise<boolean>((done) => { setTimeout(done, 1000, false).unref(); })]);

/** Các ổ đĩa đang mở được trên máy này. */
export async function drives(): Promise<string[]> {
  if (process.platform !== "win32") return ["/"];
  const all = [..."CDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `${letter}:\\`);
  const found = await Promise.all(all.map(opens));
  return all.filter((_, i) => found[i]);
}

async function roots() {
  const home = { name: basename(homedir()), path: homedir() };
  if (process.platform !== "win32") return [home, { name: "/", path: "/" }];
  return [home, ...(await drives()).map((path) => ({ name: path.slice(0, 2), path }))];
}

/** Một folder trên máy này để chọn bằng cách bấm. Đường dẫn rỗng là nơi bắt đầu: thư mục người dùng và các ổ đĩa. */
export async function listFolder(input: string, files: boolean): Promise<Omit<FolderView, "recent">> {
  const text = cleanPath(input);
  if (!text) return { path: "", parent: null, folders: await roots(), files: [] };
  if (!isAbsolute(text)) throw new Error("Không thấy folder này trên máy");
  let path = resolve(text);
  const found = await stat(path).catch(() => null);
  if (!found) throw new Error("Không thấy folder này trên máy");
  if (!found.isDirectory()) path = dirname(path);
  const entries = await readdir(path, { withFileTypes: true }).catch(() => { throw new Error("Máy không cho mở folder này"); });
  const seen = await Promise.all(entries.filter((e) => !SKIP.test(e.name)).map(async (e) => {
    const at = join(path, e.name);
    return { name: e.name, path: at, folder: e.isDirectory() || (e.isSymbolicLink() && !!(await stat(at).catch(() => null))?.isDirectory()) };
  }));
  const pick = (folder: boolean) => seen.filter((e) => e.folder === folder).sort(byName).slice(0, MAX).map(({ name, path: at }) => ({ name, path: at }));
  return { path, parent: dirname(path) === path ? "" : dirname(path), folders: pick(true), files: files ? pick(false) : [] };
}
