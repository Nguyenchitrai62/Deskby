// Nạp lại plugin sau khi sửa: node tools/lab/nap.mjs (Paseo tạm) hoặc node tools/lab/nap.mjs that (Paseo đang dùng)
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { HOME, PASEO } from "./common.mjs";

// Chạy từ một chat trong Paseo thì các biến này trỏ lệnh về chat đó.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PASEO/i.test(key)));
const home = process.argv[2] === "that" ? [] : ["--home", HOME];
const out = execFileSync("cmd.exe", ["/c", join(PASEO, "bin", "paseo.cmd"), ...home, "plugin", "reload", "paseo-office"], { encoding: "utf8", env });
console.log(out.split("\n").map((l) => l.trimEnd().replace(/\s{3,}/g, "  ")).join("\n"));
