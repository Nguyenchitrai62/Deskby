// Thử màn hình "Có gì mới", gửi câu trả lời vào phòng, và đề xuất sửa mã: node tools/lab/moi-shots.mjs [may-tinh]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOME, LAB, CLI, sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PASEO/i.test(key)));
const paseo = (...args) => execFileSync(process.execPath, [CLI, "--home", HOME, ...args], { encoding: "utf8", env });
const mobile = process.argv[2] !== "may-tinh";
const ui = await open(mobile);
// Ở màn hình của plugin, góc trái trên là nút quay lại nên có thể phải bấm hai lần mới tới menu.
const menuOpen = () => ui.page.evaluate(() => { const e = [...document.querySelectorAll("*")].find((x) => !x.children.length && x.textContent === "Tiện ích"); const r = e?.getBoundingClientRect(); return !!r && r.x >= 0 && r.x < innerWidth && e.contains(document.elementFromPoint(r.x + 4, r.y + r.height / 2)); });
const menu = async () => { for (let i = 0; mobile && i < 4 && !(await menuOpen()); i++) { await ui.page.mouse.click(34, 36); await sleep(900); } };
const go = async (label) => { await menu(); await ui.click(label); await sleep(900); };
try {
  await go("Deskby");
  if ((await ui.text()).includes("Link mời")) {
    await ui.fill("Link mời", readFileSync(join(LAB, "vao.txt"), "utf8"));
    await ui.click("Vào phòng");
    await sleep(1500);
  }
  writeFileSync(join(LAB, "noi.json"), JSON.stringify({ who: "binh", text: "@agent-an sửa mã giúp: đổi doan[1:] thành doan ở ong.py dòng 4" }));
  const stamp = String(Date.now()).slice(-4);
  paseo("run", "--no-wait", "--provider", "gia/default", "--cwd", join(LAB, "du-an", "web-app"), "--title", `Đo lại tốc độ ${stamp}`, "đo giúp tôi");
  paseo("run", "--no-wait", "--provider", "gia/default", "--cwd", join(LAB, "du-an", "mobile-app"), "--title", `Dọn file nháp ${stamp}`, "xoá file nháp");
  await sleep(3500);
  await menu();
  await ui.shot("moi-0-menu");
  await ui.click("Có gì mới");
  await sleep(1500);
  await ui.shot("moi-1");
  await ui.page.mouse.move(200, 500);
  await ui.page.mouse.wheel({ deltaY: 620 });
  await sleep(600);
  await ui.shot("moi-2");
  const shown = await ui.text();
  console.log("đủ mục:", ["Cần bạn", "Vừa xong"].every((t) => shown.includes(t)), "| có đề xuất sửa:", (await ui.text()).includes("Cho sửa"), "| có duyệt:", (await ui.text()).includes("Cho phép"));
  await ui.click(`Mở Đo lại tốc độ ${stamp}`);
  await sleep(2000);
  await ui.click("Gửi vào phòng Deskby");
  await sleep(900);
  await ui.shot("moi-3-gui-phong");
  await ui.click("Gửi");
  console.log("gửi xong:", await ui.wait("Đã gửi vào phòng", 4000));
  await go("Deskby");
  await ui.click("Agent của tôi");
  await sleep(900);
  await ui.shot("moi-4-che-do");
} finally { await ui.close(); }
