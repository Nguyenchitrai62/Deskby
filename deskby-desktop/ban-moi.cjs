// Cập nhật app máy tính: chỉ tải những file đã đổi, dựng sẵn cả bản mới ở thư mục bên cạnh trong lúc app vẫn chạy.
// Việc tráo hai thư mục lúc khởi động lại nằm ở trao.cjs. Không dùng gì của Electron để thử được bằng node.
const { createHash } = require("node:crypto");
const path = require("node:path");
const { gunzipSync, zstdDecompress } = require("node:zlib");
const { promisify } = require("node:util");
const { Worker, parentPort, workerData } = require("node:worker_threads");

const unzstd = promisify(zstdDecompress);

/** fs của Electron coi app.asar là thư mục; ở đây cần thấy nó là một file như mọi file khác. */
function plainFs() {
  try {
    return require("original-fs");
  } catch {
    return require("node:fs");
  }
}
const fs = plainFs();
const { mkdir, readFile, writeFile, rename, rm, stat, link, copyFile, readdir } = fs.promises;

const RELEASES = "https://github.com/Nguyenchitrai62/Deskby/releases";
const NOTE = "ban-moi-windows.json";
const SAFE_NAME = /^[\w.-]+$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** Hai mẩu cách nhau dưới mức này thì tải liền một lượt, đỡ tốn hơn mở thêm một lượt hỏi. */
const GAP = 64 * 1024;
const RANGE = 16 * 1024 * 1024;
const RETRY_MS = [2000, 5000, 10_000, 20_000, 30_000];

/** Các thư mục nằm cạnh thư mục cài. Phải cùng ổ đĩa để liên kết file và đổi tên được ngay. */
function placesOf(installDir) {
  return {
    installDir,
    next: `${installDir}-moi`,
    old: `${installDir}-cu`,
    helper: `${installDir}-trao`,
  };
}

const sha256Of = (body) => createHash("sha256").update(body).digest("hex");

async function hashFile(file, size) {
  if (size < 8 * 1024 * 1024) return sha256Of(await readFile(file));
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1024 * 1024 })) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

/** Chạy `work` cho từng phần tử, tối đa `width` việc cùng lúc. */
async function each(items, width, work) {
  let at = 0;
  const lane = async () => {
    while (at < items.length) await work(items[at++]);
  };
  await Promise.all(Array.from({ length: width }, lane));
}

/** Danh sách file đến từ mạng, nên chỉ nhận đường dẫn nằm gọn trong thư mục cài. */
function checkFiles(files) {
  if (!Array.isArray(files) || files.length === 0) throw new Error("Danh sách file không đúng");
  for (const { path: name, sha256, offset, length, size } of files) {
    const clean =
      typeof name === "string" &&
      name.split("/").every((part) => part && part !== "." && part !== ".." && !/[\\:]/.test(part));
    if (!clean || !SHA256.test(sha256)) throw new Error("Danh sách file không đúng");
    if (![offset, length, size].every((n) => Number.isSafeInteger(n) && n >= 0)) {
      throw new Error("Danh sách file không đúng");
    }
  }
  return files;
}

/** Gom các mẩu nằm gần nhau trong gói thành từng đoạn để tải. */
function rangesOf(files) {
  const ranges = [];
  for (const file of [...files].sort((a, b) => a.offset - b.offset)) {
    const end = file.offset + file.length;
    const last = ranges.at(-1);
    if (last && file.offset - last.end <= GAP && end - last.start <= RANGE) {
      last.end = Math.max(last.end, end);
      last.files.push(file);
    } else ranges.push({ start: file.offset, end, files: [file] });
  }
  return ranges;
}

/** File nào trên máy đã đúng nội dung thì liên kết sang bản mới, không chép và không tải. Trả về những file còn thiếu. */
async function reuse({ installDir, next, files }) {
  const folders = new Set(files.map((file) => path.dirname(path.join(next, file.path))));
  await each([...folders], 16, (dir) => mkdir(dir, { recursive: true }));
  const missing = [];
  await each(files, 32, async (file) => {
    const target = path.join(next, file.path);
    if ((await stat(target).catch(() => null))?.size === file.size) return; // còn từ lần dựng dở
    const have = path.join(installDir, file.path);
    const same =
      (await stat(have).catch(() => null))?.size === file.size &&
      (await hashFile(have, file.size)) === file.sha256;
    if (!same) missing.push(file);
    else await link(have, target).catch(() => copyFile(have, target));
  });
  return missing;
}

/** Hơn chục nghìn file: ở tiến trình chính của Electron mất hơn một phút, ở luồng riêng chỉ vài giây. */
function reuseAside(input) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { reuse: input } });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("Chưa dựng được bản mới")));
  });
}

if (workerData?.reuse) {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- luồng của Node, không phải cửa sổ web
  void reuse(workerData.reuse).then((missing) => parentPort.postMessage(missing));
}

class Updates {
  /**
   * @param {{ installDir: string, installed: number, stateFile: string, home: string, web?: typeof fetch, retry?: number[] }} options
   * `home` là ~/.deskby-app: máy dựng app lấy bản mới ở đó, máy khác lấy ở GitHub Releases.
   */
  constructor({ installDir, installed, stateFile, home, web = fetch, retry = RETRY_MS }) {
    Object.assign(this, { installed, stateFile, home, web, retry });
    this.places = placesOf(installDir);
    this.state = { phase: "idle", build: 0, size: 0, notes: "", percent: 0, error: "" };
    this.listeners = new Set();
    this.working = null;
  }

  onChange(listener) {
    this.listeners.add(listener);
  }

  set(change) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener(this.state);
  }

  /** Bản đã dựng xong và mới hơn bản đang chạy; chưa có thì null. */
  async ready() {
    try {
      const staged = JSON.parse(await readFile(this.stateFile, "utf8"));
      if (!(staged.build > this.installed)) return null;
      await stat(path.join(this.places.next, "Deskby.exe"));
      return staged;
    } catch {
      return null;
    }
  }

  /** Dọn đồ của lần cập nhật trước. Gọi lúc mở app, sau khi chắc chắn không tráo bản nữa. */
  async clean() {
    const { old, helper, next } = this.places;
    // Bản 0.0.4 trở về trước giữ bộ cài đã tải trong thư mục này.
    const installers = path.join(path.dirname(this.stateFile), "ban-moi");
    const gone = [helper, installers];
    // Kèm cả "-cu-<giờ>": bản cũ mà lần trước chưa dọn được.
    const beside = path.dirname(old);
    for (const name of await readdir(beside)) {
      if (name.startsWith(path.basename(old))) gone.push(path.join(beside, name));
    }
    if (!(await this.ready()) && !(await this.unfinished())) gone.push(next);
    for (const dir of gone) {
      // Còn tiến trình cũ giữ file thì lần mở sau dọn tiếp.
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  }

  /** Bản đang dựng dở thì giữ lại để làm tiếp, khỏi tải lại từ đầu. */
  async unfinished() {
    try {
      const { building } = JSON.parse(await readFile(this.stateFile, "utf8"));
      return building > this.installed;
    } catch {
      return false;
    }
  }

  /** Tìm bản mới và dựng sẵn. Gọi lại lúc đang làm thì đợi chung một lượt. */
  check() {
    this.working ??= this.run().finally(() => {
      this.working = null;
    });
    return this.working;
  }

  async run() {
    if (this.state.phase === "installing") return;
    const staged = await this.ready();
    if (staged) this.set({ ...staged, phase: "ready", percent: 100, error: "" });
    const offer = await this.find();
    if (!offer || offer.build <= Math.max(this.installed, staged?.build ?? 0)) return;
    this.set({
      phase: "loading",
      build: offer.build,
      notes: offer.notes,
      size: 0,
      percent: 0,
      error: "",
    });
    try {
      await this.stage(offer);
      this.set({ phase: "ready", percent: 100 });
    } catch (error) {
      this.set({ phase: "failed", error: error.message });
    }
  }

  async find() {
    const offers = await Promise.all(
      [this.fromBuilder(), this.fromGitHub()].map((o) => o.catch(() => null)),
    );
    return offers.filter(Boolean).sort((a, b) => b.build - a.build)[0] ?? null;
  }

  async fromBuilder() {
    const note = JSON.parse(await readFile(path.join(this.home, NOTE), "utf8"));
    const from = this.offerOf(note.build, note.notes, note.update);
    return (
      from && {
        ...from,
        list: () => readFile(path.join(this.home, note.update.list.file)),
        part: async (start, end) => {
          const handle = await fs.promises.open(path.join(this.home, note.update.pack.file));
          try {
            const { buffer, bytesRead } = await handle.read(
              Buffer.alloc(end - start),
              0,
              end - start,
              start,
            );
            return buffer.subarray(0, bytesRead);
          } finally {
            await handle.close();
          }
        },
      }
    );
  }

  /** `deskby-update.json` do scripts/phat-hanh.mjs đưa lên cùng file cài. */
  async fromGitHub() {
    const response = await this.web(`${RELEASES}/latest/download/deskby-update.json`);
    if (!response.ok) return null;
    const { version, build, notes, windows } = await response.json();
    const from = SAFE_NAME.test(version) && this.offerOf(build, notes, windows?.update);
    if (!from) return null;
    const at = (file) => `${RELEASES}/download/v${version}/${file}`;
    return {
      ...from,
      list: async () => {
        const answer = await this.web(at(windows.update.list.file));
        if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
        return Buffer.from(await answer.arrayBuffer());
      },
      part: async (start, end) => {
        const answer = await this.web(at(windows.update.pack.file), {
          headers: { range: `bytes=${start}-${end - 1}` },
        });
        // 200 nghĩa là máy chủ trả cả gói, không phải đoạn cần lấy.
        if (answer.status !== 206) throw new Error(`HTTP ${answer.status}`);
        return Buffer.from(await answer.arrayBuffer());
      },
    };
  }

  offerOf(build, notes, update) {
    const good =
      Number.isInteger(build) &&
      update &&
      SAFE_NAME.test(update.list?.file) &&
      SHA256.test(update.list?.sha256) &&
      SAFE_NAME.test(update.pack?.file);
    return good ? { build, notes: String(notes ?? ""), sha256: update.list.sha256 } : null;
  }

  async stage(offer) {
    const { installDir, next } = this.places;
    const body = await this.retrying(offer.list);
    if (sha256Of(body) !== offer.sha256) throw new Error("Danh sách file tải về không khớp");
    const files = checkFiles(JSON.parse(gunzipSync(body).toString("utf8")).files);

    await this.claim(offer.build);
    const missing = await reuseAside({ installDir, next, files });
    await this.keepUninstaller();
    await this.fetchAll(offer, missing);
    await writeFile(
      this.stateFile,
      JSON.stringify({ build: offer.build, notes: offer.notes, size: this.state.size }),
    );
  }

  /** Thư mục `next` chỉ chứa đúng một bản: dở của bản khác thì bỏ. */
  async claim(build) {
    let before = 0;
    try {
      before = JSON.parse(await readFile(this.stateFile, "utf8")).building;
    } catch {
      /* chưa dựng bản nào */
    }
    if (before !== build) {
      // Xoá giấy báo trước, để không bao giờ có lúc giấy báo còn mà thư mục đã thiếu file.
      await rm(this.stateFile, { force: true });
      await rm(this.places.next, { recursive: true, force: true, maxRetries: 3 });
    }
    await mkdir(this.places.next, { recursive: true });
    await writeFile(this.stateFile, JSON.stringify({ building: build }));
  }

  /** Trình gỡ do bộ cài sinh ra nên không có trong danh sách; phải mang theo để còn gỡ được app. */
  async keepUninstaller() {
    const { installDir, next } = this.places;
    for (const name of await readdir(installDir)) {
      if (!/^Uninstall .*\.exe$/i.test(name)) continue;
      const target = path.join(next, name);
      if (await stat(target).catch(() => null)) continue;
      await link(path.join(installDir, name), target).catch(() =>
        copyFile(path.join(installDir, name), target),
      );
    }
  }

  async fetchAll(offer, missing) {
    const ranges = rangesOf(missing);
    const total = ranges.reduce((sum, { start, end }) => sum + end - start, 0);
    this.set({ phase: "loading", size: total });
    let done = 0;
    await each(ranges, 4, async ({ start, end, files }) => {
      await this.retrying(async () => {
        const body = end > start ? await offer.part(start, end) : Buffer.alloc(0);
        if (body.length !== end - start) throw new Error("Tải về bị thiếu");
        for (const file of files)
          await this.unpack(
            file,
            body.subarray(file.offset - start, file.offset - start + file.length),
          );
      });
      done += end - start;
      this.set({ phase: "loading", percent: Math.floor((done / Math.max(1, total)) * 100) });
    });
  }

  async unpack(file, packed) {
    const body = file.size ? await unzstd(packed) : Buffer.alloc(0);
    if (sha256Of(body) !== file.sha256) throw new Error("File tải về không khớp");
    const target = path.join(this.places.next, file.path);
    // Ghi xong mới đổi tên: có mặt đúng tên nghĩa là đã đủ.
    await writeFile(`${target}.dang-tai`, body);
    await rename(`${target}.dang-tai`, target);
  }

  /** Mất mạng thì chờ rồi thử lại; hết lượt thì để lần tìm sau làm tiếp phần còn thiếu. */
  async retrying(work) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await work();
      } catch (error) {
        if (attempt >= this.retry.length) throw error;
        this.set({ phase: "waiting" });
        await new Promise((done) => setTimeout(done, this.retry[attempt]));
      }
    }
  }
}

module.exports = { Updates };
