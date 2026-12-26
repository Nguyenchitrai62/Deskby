// App riêng: có việc chờ thì mở app vào thẳng Có gì mới; không có thì ở lại chat cũ: node tools/lab/mo-app.mjs
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { HOME, LAB, CLI, sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PASEO/i.test(key)));
const paseo = (...args) => execFileSync(process.execPath, [CLI, "--home", HOME, ...args], { encoding: "utf8", env });
const where = async (label) => {
  const ui = await open(true);
  try {
    await sleep(5000);
    const text = await ui.text();
    console.log(`${label}: ${text.includes("Cần bạn") && text.includes("Có gì mới") ? "vào Có gì mới" : "ở lại chat"} (${new URL(ui.page.url()).pathname.split("/").slice(-2).join("/").slice(0, 50)})`);
    await ui.shot("mo-app");
  } finally { await ui.close(); }
};
await where("không có việc chờ");
paseo("run", "--no-wait", "--provider", "gia/default", "--cwd", join(LAB, "du-an", "mobile-app"), "--title", "Dọn file tạm", "xoá file nháp");
await sleep(2500);
await where("có việc chờ");
