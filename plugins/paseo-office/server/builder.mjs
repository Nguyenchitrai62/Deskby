// Cho agent xem mã và sửa mã, luôn ở chỗ riêng: xem trên bản chép đã che khoá, sửa trên một nhánh mới trong worktree riêng.
// Không đẩy, không gộp, không chạy lệnh nào trong repo. Mọi giới hạn ở đây do code giữ, không trông vào lời dặn agent.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
export const SMALL = { files: 5, lines: 150 };
/** Những file có thể khiến máy chủ nhân tự chạy lệnh, hoặc đổi luật làm việc: agent không bao giờ được sửa. */
const PROTECTED = /(^|\/)(\.git($|\/|attributes$|modules$)|\.claude\/|\.codex\/|\.cursor\/|\.vscode\/|\.idea\/|\.husky\/|\.github\/|\.gitlab-ci[^/]*$|\.mcp\.json$|lefthook[^/]*$|\.pre-commit[^/]*$|\.env[^/]*$|\.npmrc$|paseo\.json$|(CLAUDE|AGENTS|GEMINI)\.md$|[^/]+\.(pem|key|pfx|p12)$)/i;

/** Tắt mọi thứ có thể chạy lệnh từ cấu hình repo: hook, theo dõi file, ký commit. */
const SAFE = (hooks) => ["-c", `core.hooksPath=${hooks}`, "-c", "core.fsmonitor=false", "-c", "commit.gpgsign=false", "-c", "core.quotepath=false"];

export class Builder {
  /** @param {{ dir: string }} options `dir`: nơi để bản chép và các nhánh đang sửa. */
  constructor({ dir }) {
    this.dir = dir;
    this.hooks = join(dir, "khong-hook");
    mkdirSync(this.hooks, { recursive: true });
  }

  async git(cwd, ...args) {
    const { stdout } = await exec("git", [...SAFE(this.hooks), "-C", cwd, ...args], { maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    return stdout.trim();
  }

  /** Tên hiển thị của từng repo; hai repo trùng tên thì báo lỗi để khỏi sửa nhầm. */
  names(repos) {
    const byName = new Map();
    for (const repo of repos) {
      const name = basename(repo.replace(/[\\/]+$/, ""));
      if (byName.has(name)) throw new Error(`Có hai repo cùng tên ${name}`);
      byName.set(name, repo);
    }
    return byName;
  }

  async check(repos) {
    this.names(repos);
    for (const repo of repos) {
      const top = await this.git(repo, "rev-parse", "--show-toplevel").catch(() => null);
      if (!top) throw new Error(`Không phải repo git: ${repo}`);
    }
  }

  /** Bản chép mã để agent đọc: chỉ file đã đưa vào git, đã qua `clean`. Repo chưa đổi thì dùng lại bản cũ. */
  async snapshot(repos, clean) {
    const root = join(this.dir, "ma-nguon");
    mkdirSync(root, { recursive: true });
    const dirs = [];
    for (const [name, repo] of this.names(repos)) {
      const target = join(root, name);
      const stamp = join(root, `${name}.phien-ban`);
      const head = `${repo} ${await this.git(repo, "rev-parse", "HEAD")}`;
      if (!existsSync(target) || !existsSync(stamp) || readFileSync(stamp, "utf8") !== head) {
        rmSync(target, { recursive: true, force: true });
        rmSync(stamp, { force: true });
        mkdirSync(target, { recursive: true });
        const tar = join(root, `${name}.tar`);
        await this.git(repo, "archive", "--format=tar", "-o", tar, "HEAD");
        const command = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
        await exec(command, ["-xf", tar, "-C", target], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
        rmSync(tar, { force: true });
        clean(target);
        writeFileSync(stamp, head);
      }
      dirs.push(target);
    }
    return dirs;
  }

  /**
   * Mở nhánh riêng, để `edit(dir)` sửa file, rồi kiểm và lưu lại.
   * `limit`: mức nhỏ cho phép tự sửa; vượt thì vẫn giữ nhánh nhưng báo `big`.
   */
  async build({ repo, id, title, edit, limit = null }) {
    const branch = `office/viec-${id}`;
    const dir = join(this.dir, "nhanh", `viec-${id}`);
    await this.drop({ repo, branch, dir });
    await this.git(repo, "worktree", "add", "-q", "-b", branch, dir, "HEAD");
    try {
      const from = await this.git(repo, "rev-parse", "--abbrev-ref", "HEAD");
      const gitDir = await this.git(dir, "rev-parse", "--absolute-git-dir");
      const pointer = readFileSync(join(dir, ".git"), "utf8");
      const result = await edit(dir);
      if (result.kind === "error") throw Object.assign(new Error(result.reason), { result });
      if (!existsSync(join(dir, ".git")) || readFileSync(join(dir, ".git"), "utf8") !== pointer) throw new Error("Agent đụng vào phần của git");
      const at = ["--git-dir", gitDir, "--work-tree", dir];
      await this.git(dir, ...at, "add", "-A");
      const stat = (await this.git(dir, ...at, "diff", "--cached", "--no-renames", "--numstat")).split("\n").filter(Boolean).map((l) => l.split("\t"));
      if (!stat.length) throw new Error("Agent không sửa được gì");
      const bad = stat.map((s) => s[2]).filter((f) => PROTECTED.test(f));
      if (bad.length) throw new Error(`Agent sửa file không được phép: ${bad.slice(0, 3).join(", ")}`);
      const count = (i) => stat.reduce((sum, s) => sum + (Number(s[i]) || 0), 0);
      const change = { files: stat.map((s) => s[2]), added: count(0), removed: count(1) };
      await this.git(dir, ...at, "commit", "-q", "-m", `${title.replace(/\s+/g, " ").slice(0, 70)}\n\nAgent sửa theo việc ${id} trong Deskby, chờ người kiểm tra.`);
      return { result, branch, dir, from, ...change, big: !!limit && (stat.length > limit.files || change.added + change.removed > limit.lines) };
    } catch (error) {
      await this.drop({ repo, branch, dir });
      throw error;
    }
  }

  /** Bỏ nhánh do chính chỗ này tạo ra; nhánh khác thì không đụng. */
  async drop({ repo, branch, dir }) {
    if (!/^office\/viec-\d+$/.test(branch) || !dir.startsWith(this.dir)) throw new Error("Không phải nhánh của Deskby");
    if (existsSync(dir)) await this.git(repo, "worktree", "remove", "--force", dir).catch(() => rmSync(dir, { recursive: true, force: true }));
    await this.git(repo, "worktree", "prune").catch(() => {});
    if (await this.git(repo, "rev-parse", "--verify", "-q", `refs/heads/${branch}`).catch(() => "")) await this.git(repo, "branch", "-q", "-D", branch);
  }
}
