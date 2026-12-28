import { createHash } from "node:crypto";
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import type { AppKind, AppUpdate } from "../shared/work";
import { readJson, writeJson } from "./json-file.ts";

/** Máy dựng app (của An) có giấy báo ở đây sau mỗi lần dựng. */
const HOME = join(homedir(), ".deskby-app");
const KINDS: Record<AppKind, { note: string; api: string; name: (build: number) => string; old: RegExp }> = {
  android: { note: "ban-moi.json", api: "/api/app", name: (build) => `deskby-${build}.apk`, old: /^(deskby|deskby)-\d+\.apk/ },
  windows: { note: "ban-moi-windows.json", api: "/api/app/windows", name: (build) => `Deskby-Setup-${build}.exe`, old: /^Deskby-Setup-\d+\.exe/ },
};
const PART = 384 * 1024;
type Latest = AppUpdate & { file: string };
type Remote = { get(path: string): Promise<Response> };

/** File cài app: máy dựng app thì có sẵn, máy của người khác thì lấy từ server Deskby về một lần rồi phát cho điện thoại và app máy tính. */
export class AppUpdates {
  private readonly dir: string;
  private readonly remote: Remote;
  private readonly home: string;
  private readonly fetching = new Map<AppKind, Promise<void>>();

  constructor({ dir, remote, home = HOME }: { dir: string; remote: Remote; home?: string }) {
    this.dir = join(dir, "ban-moi");
    this.remote = remote;
    this.home = home;
    mkdirSync(this.dir, { recursive: true });
  }

  async latest(kind: AppKind = "android"): Promise<AppUpdate | null> {
    if (!existsSync(join(this.home, KINDS[kind].note))) {
      const pulling = this.fetching.get(kind) ?? this.pull(kind).catch(() => {}).finally(() => { this.fetching.delete(kind); });
      this.fetching.set(kind, pulling);
      await pulling;
    }
    const l = this.newest(kind);
    return l && { build: l.build, size: l.size, notes: l.notes, ...(l.sha256 ? { sha256: l.sha256 } : {}) };
  }

  /** Một mẩu của file cài. Chỉ đưa đúng file đã ghi trong giấy báo, app không chỉ được đường dẫn nào khác. */
  part(build: number, offset: number, kind: AppKind = "android"): { data: string; next: number } {
    const l = this.newest(kind);
    if (!l || l.build !== build) throw new Error("Bản này vừa được thay bằng bản mới hơn, bấm cập nhật lại nhé");
    const fd = openSync(l.file, "r");
    try {
      const buffer = Buffer.alloc(PART);
      const size = readSync(fd, buffer, 0, PART, offset);
      return { data: buffer.subarray(0, size).toString("base64"), next: offset + size };
    } finally { closeSync(fd); }
  }

  private newest(kind: AppKind): Latest | null {
    const found = [this.home, this.dir].map((at) => readJson<Latest | null>(join(at, KINDS[kind].note), null)).filter((l): l is Latest => !!l && existsSync(l.file));
    return found.sort((a, b) => b.build - a.build)[0] ?? null;
  }

  private async pull(kind: AppKind): Promise<void> {
    const { note, api, name, old } = KINDS[kind];
    const res = await this.remote.get(api);
    if (!res.ok) return;
    const { latest } = (await res.json()) as { latest: (AppUpdate & { sha256: string }) | null };
    if (!latest || latest.build <= (this.newest(kind)?.build ?? 0)) return;
    const file = join(this.dir, name(latest.build));
    const body = await this.remote.get(`${api}/${latest.build}`);
    if (!body.ok || !body.body) return;
    await pipeline(Readable.fromWeb(body.body as ReadableStream), createWriteStream(`${file}.dang-tai`));
    const hash = createHash("sha256");
    await pipeline(createReadStream(`${file}.dang-tai`), hash);
    if (hash.digest("hex") !== latest.sha256) { rmSync(`${file}.dang-tai`, { force: true }); throw new Error("File cài tải về không khớp"); }
    renameSync(`${file}.dang-tai`, file);
    writeJson(join(this.dir, note), { build: latest.build, size: latest.size, notes: latest.notes, sha256: latest.sha256, file });
    for (const other of readdirSync(this.dir)) if (old.test(other) && other !== name(latest.build)) rmSync(join(this.dir, other), { force: true });
  }
}
