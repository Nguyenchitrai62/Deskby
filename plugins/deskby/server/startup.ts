import { execFile } from "node:child_process";
import { basename } from "node:path";
import { promisify } from "node:util";

const RUN = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const APPROVED = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";
/** Cùng mục với mục app tự đăng ký, xem deskby-desktop/main.cjs. */
const NAME = "vn.trainc.deskby";
type Reg = (...args: string[]) => Promise<string>;
const reg: Reg = async (...args) => (await promisify(execFile)("reg.exe", args, { windowsHide: true })).stdout;

/**
 * Cho Deskby tự mở khi đăng nhập Windows. Dùng đúng danh sách Startup của Windows, nên cũng thấy và tắt được
 * ở Task Manager hoặc Settings > Apps > Startup. Trả về null khi máy không phải Windows hoặc phần nền không chạy từ bản máy tính.
 */
export class Startup {
  private readonly exe: string | null;
  private readonly reg: Reg;
  constructor({ platform = process.platform as string, exe = process.execPath, run = reg }: { platform?: string; exe?: string; run?: Reg } = {}) {
    this.exe = platform === "win32" && basename(exe.replaceAll("\\", "/")).toLowerCase() === "deskby.exe" ? exe : null;
    this.reg = run;
  }

  async read(): Promise<{ on: boolean } | null> {
    if (!this.exe) return null;
    if (!(await this.reg("query", RUN, "/v", NAME).catch(() => ""))) return { on: false };
    // Người dùng tắt trong Windows thì dòng vẫn còn, chỉ bị đánh dấu ở đây: byte đầu lẻ là đang tắt.
    const mark = /REG_BINARY\s+([0-9A-F]{2})/i.exec(await this.reg("query", APPROVED, "/v", NAME).catch(() => ""));
    return { on: !mark || parseInt(mark[1], 16) % 2 === 0 };
  }

  async set(on: boolean): Promise<void> {
    if (!this.exe) throw new Error("Máy này không đặt được");
    // Tắt thì vẫn giữ mục và chỉ đánh dấu, như Windows làm. Xoá hẳn thì lần mở sau app tưởng máy mới và bật lại.
    if (!on) await this.reg("add", APPROVED, "/v", NAME, "/t", "REG_BINARY", "/d", "030000000000000000000000", "/f");
    else {
      await this.reg("add", RUN, "/v", NAME, "/t", "REG_SZ", "/d", `"${this.exe}" --an`, "/f");
      await this.reg("delete", APPROVED, "/v", NAME, "/f").catch(() => ""); // bỏ dấu "đang tắt" cũ nếu có
    }
  }
}
