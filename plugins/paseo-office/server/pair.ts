import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

/** Link ghép thiết bị do chính Paseo tạo. Có giá trị như mật khẩu: không ghi log, không lưu lại. */
export async function pairLink(): Promise<string> {
  const cli = join(dirname(process.execPath), "resources", "bin", "paseo.cmd");
  const home = process.env.PASEO_HOME;
  // Biến của phiên đang chạy sẽ trỏ lệnh sang chỗ khác, chỉ giữ thư mục dữ liệu.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PASEO|ELECTRON)/i.test(key)));
  const { stdout } = await promisify(execFile)("cmd.exe", ["/c", cli, "daemon", "pair", "--json", ...(home ? ["--home", home] : [])], { env, windowsHide: true, timeout: 30_000 })
    .catch(() => { throw new Error("Máy tính chưa tạo được link ghép"); });
  const { url } = JSON.parse(stdout) as { url?: string };
  if (!url?.includes("#offer=")) throw new Error("Relay đang tắt trên máy tính nên chưa tạo được link ghép");
  return url;
}
