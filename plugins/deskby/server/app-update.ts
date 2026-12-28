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
/** Đợi tải tới mức này thôi, lâu hơn thì tải tiếp ngầm và báo ở lần hỏi sau. */
const WAIT = 20_000;
const RELEASES = "https://github.com/Nguyenchitrai62/Deskby/releases";
type Latest = AppUpdate & { file: string };
/** Bản mới nhất ở một nơi, kèm cách lấy file. */
type Offer = AppUpdate & { sha256: string; open(): Promise<Response> };
type Release = { version: string; build: number; notes: string } & Partial<Record<AppKind, { file: string; size: number; sha256: string }>>;
type Remote = { get(path: string): Promise<Response> };

/** File cài app: máy dựng app thì có sẵn, máy của người khác thì lấy từ GitHub Releases, hoặc máy chủ phòng, về một lần rồi phát cho điện thoại và app máy tính. */
export class AppUpdates {
  private readonly dir: string;
  private readonly remote: Remote;
  private readonly home: string;
  private readonly web: (url: string) => Promise<Response>;
  private readonly wait: number;
  private readonly fetching = new Map<AppKind, Promise<void>>();

  constructor({ dir, remote, home = HOME, web = (url) => fetch(url), wait = WAIT }: { dir: string; remote: Remote; home?: string; web?: (url: string) => Promise<Response>; wait?: number }) {
    this.dir = join(dir, "ban-moi");
    this.remote = remote;
    this.home = home;
    this.web = web;
    this.wait = wait;
    mkdirSync(this.dir, { recursive: true });
  }

  async latest(kind: AppKind = "android"): Promise<AppUpdate | null> {
    if (!existsSync(join(this.home, KINDS[kind].note))) {
      const pulling = this.fetching.get(kind) ?? this.pull(kind).catch(() => {}).finally(() => { this.fetching.delete(kind); });
      this.fetching.set(kind, pulling);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([pulling, new Promise<void>((done) => { timer = setTimeout(done, this.wait); })]);
      clearTimeout(timer);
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

  /** `deskby-update.json` do scripts/phat-hanh.mjs đưa lên cùng file cài. */
  private async fromGitHub(kind: AppKind): Promise<Offer | null> {
    const res = await this.web(`${RELEASES}/latest/download/deskby-update.json`);
    if (!res.ok) return null;
    const release = (await res.json()) as Release;
    const found = release[kind];
    if (!found || !Number.isInteger(release.build) || !/^[\w.-]+$/.test(release.version) || !/^[\w.-]+$/.test(found.file)) return null;
    return { build: release.build, notes: release.notes, size: found.size, sha256: found.sha256, open: () => this.web(`${RELEASES}/download/v${release.version}/${found.file}`) };
  }

  private async fromRooms(kind: AppKind): Promise<Offer | null> {
    const { api } = KINDS[kind];
    const res = await this.remote.get(api);
    if (!res.ok) return null;
    const { latest } = (await res.json()) as { latest: (AppUpdate & { sha256: string }) | null };
    return latest && { ...latest, open: () => this.remote.get(`${api}/${latest.build}`) };
  }

  private async pull(kind: AppKind): Promise<void> {
    const { note, name, old } = KINDS[kind];
    const offers = await Promise.all([this.fromGitHub(kind).catch(() => null), this.fromRooms(kind).catch(() => null)]);
    const latest = offers.filter((o) => o !== null).sort((a, b) => b.build - a.build)[0];
    if (!latest || latest.build <= (this.newest(kind)?.build ?? 0)) return;
    const file = join(this.dir, name(latest.build));
    const body = await latest.open();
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
