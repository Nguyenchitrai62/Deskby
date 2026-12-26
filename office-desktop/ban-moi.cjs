// Giữ file cài bản mới trong lúc giao diện tải từng mẩu về. Không dùng gì của Electron để thử được bằng node.
const { createHash } = require("node:crypto");
const {
  appendFileSync,
  createReadStream,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} = require("node:fs");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");

const NAME = /^Deskby-Setup-(\d+)\.exe$/;

class NewVersion {
  constructor(dir) {
    this.dir = dir;
    this.build = 0;
    /** Mã băm đã khớp; chưa có thì không cho cài. */
    this.sha256 = "";
  }

  get file() {
    return path.join(this.dir, `Deskby-Setup-${this.build}.exe`);
  }

  size() {
    return statSync(this.file, { throwIfNoEntry: false })?.size ?? 0;
  }

  /** Xoá file cài của những bản không hơn bản đang chạy. */
  clean(installed) {
    this.sweep((build) => build > installed);
  }

  /** Chọn bản sẽ tải, trả về số byte đã có từ lần trước. */
  prepare(build) {
    if (!Number.isInteger(build) || build <= 0) throw new Error("Số bản không đúng");
    mkdirSync(this.dir, { recursive: true });
    if (build !== this.build) this.sha256 = "";
    this.build = build;
    this.sweep((other) => other === build);
    return this.size();
  }

  append(base64) {
    this.sha256 = "";
    appendFileSync(this.file, Buffer.from(base64, "base64"));
    return this.size();
  }

  discard() {
    this.sha256 = "";
    rmSync(this.file, { force: true });
  }

  /** File tải đủ phải đúng mã băm của bản đã phát. */
  async verify(sha256) {
    this.sha256 = "";
    if (!/^[0-9a-f]{64}$/.test(sha256) || (await this.hash()) !== sha256) return false;
    this.sha256 = sha256;
    return true;
  }

  /** Đường dẫn file để chạy, soát lại lần nữa vì từ lúc tải tới lúc bấm có thể đã lâu. */
  async ready() {
    if (!this.sha256 || (await this.hash()) !== this.sha256) return null;
    return this.file;
  }

  async hash() {
    if (!this.size()) return "";
    const hash = createHash("sha256");
    await pipeline(createReadStream(this.file), hash);
    return hash.digest("hex");
  }

  sweep(keep) {
    let names = [];
    try {
      names = readdirSync(this.dir);
    } catch {
      return; // chưa tải bản nào
    }
    for (const name of names) {
      const build = NAME.exec(name)?.[1];
      if (build && !keep(Number(build))) rmSync(path.join(this.dir, name), { force: true });
    }
  }
}

module.exports = { NewVersion };
