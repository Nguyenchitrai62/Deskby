// Thử tìm phòng, xin vào, duyệt, chọn ai thấy phòng (app và web): node tools/lab/xin-shots.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LAB, PORTS, sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const url = `http://127.0.0.1:${PORTS.deskby}`;
const ui = await open(true);
const { page } = ui;
const menuOpen = () => page.evaluate(() => {
  const e = [...document.querySelectorAll("*")].find((x) => !x.children.length && x.textContent === "Tiện ích");
  const r = e?.getBoundingClientRect();
  return !!r && r.x >= 0 && r.x < innerWidth && e.contains(document.elementFromPoint(r.x + 4, r.y + r.height / 2));
});
const go = async (label) => {
  for (let i = 0; i < 4 && !(await menuOpen()); i++) { await page.mouse.click(34, 36); await sleep(900); }
  await ui.click(label);
  await sleep(900);
};
try {
  await go("Deskby");
  if ((await ui.text()).includes("Link mời")) {
    await ui.fill("Link mời", readFileSync(join(LAB, "vao.txt"), "utf8"));
    await ui.click("Vào phòng");
    await sleep(1500);
  }
  await ui.click("Thêm phòng");
  await sleep(600);
  await ui.shot("xin-1");
  await ui.fill("Tạo phòng mới", "Lỗi trang giỏ hàng");
  await ui.click("Tạo phòng");
  await sleep(1200);
  const { rooms } = await (await fetch(`${url}/api/directory`)).json();
  console.log("người lạ thấy:", rooms.map((r) => r.name).join(", "));
  // Trang web của người lạ, khổ điện thoại.
  const web = await page.browser().newPage();
  const shot = (n) => web.screenshot({ path: join(LAB, "anh", `dt-xin-${n}.png`) });
  await web.setViewport({ width: 393, height: 852, deviceScaleFactor: 2 });
  await web.goto(url);
  await sleep(900);
  await shot(2);
  const press = (t) => web.evaluate((x) => [...document.querySelectorAll("button")].find((b) => b.textContent === x)?.click(), t);
  await press("Xin vào");
  await sleep(300);
  const [name, note] = await web.$$("dialog input");
  await name.type("Phạm Minh Anh");
  await note.type("Mình bên thiết kế, cần hỏi về đầu phun");
  await press("Gửi lời xin");
  await sleep(1200);
  await shot(3);
  await page.bringToFront();
  await go("Có gì mới");
  await sleep(600);
  await ui.shot("xin-4");
  await ui.click("Cho vào");
  await web.bringToFront();
  await sleep(6500);
  await shot(5);
  console.log("người lạ đã vào:", (await web.evaluate(() => document.body.innerText)).includes("Lỗi trang giỏ hàng"));
} finally { await ui.close(); }
