// Thử nút trả lời nhanh và duyệt ngay trong danh sách chat: node tools/lab/duyet-shots.mjs
// Cần chat còn sống trong Paseo tạm: chạy lich-shots.mjs trước.
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const CHAT = "Xem log train đêm qua, có lỗi thì báo nguyên nhân";
const ui = await open(true);
const { page } = ui;
const menu = async () => { await page.mouse.click(34, 36); await sleep(900); };
const say = async (text) => {
  const boxes = await page.$$("textarea");
  const seen = await Promise.all(boxes.map((e) => e.boundingBox()));
  const at = seen.findIndex(Boolean);
  await boxes[at].click();
  await page.keyboard.down("Control"); await page.keyboard.press("KeyA"); await page.keyboard.up("Control");
  await boxes[at].type(text);
  await sleep(300);
  // Trên điện thoại Enter là xuống dòng; nút gửi là nút tròn ở góc phải dưới.
  await page.mouse.click(350, 809);
  await sleep(300);
};
/** Nút trong menu, không phải nút cùng tên ở chat nằm phía sau. */
const inMenu = (label) => page.evaluate((t) => {
  const button = [...document.querySelectorAll('[role=button],button')].find((e) => {
    if ((e.getAttribute("aria-label") ?? e.innerText?.trim()) !== t) return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  const r = button?.getBoundingClientRect();
  return r ? [r.x + r.width / 2, r.y + r.height / 2] : null;
}, label);
try {
  await menu();
  await ui.click(CHAT);
  await sleep(1500);
  if ((await ui.text()).includes("Bạn muốn làm thế nào?")) { await ui.click("Từ chối"); await sleep(1200); }
  await say("kiểm tra giúp mình");
  await sleep(2000);
  console.log("có nút Làm đi:", await ui.wait("Khoan, nói kĩ hơn", 5000), "| vạch hiện nhầm:", (await ui.text()).includes("Mới từ lúc bạn rời đi"));
  await ui.shot("duyet-1-nut-nhanh");
  await ui.click("Làm đi");
  await sleep(2000);
  await ui.shot("duyet-2-da-bam");
  await say("xoá file nháp");
  await sleep(1500);
  await ui.shot("duyet-3-chat-xin-phep");
  await menu();
  await sleep(900);
  await ui.shot("duyet-4-danh-sach");
  const at = await inMenu("Cho phép");
  if (at) await page.mouse.click(...at);
  await sleep(1500);
  await ui.shot("duyet-5-da-duyet");
  const row = await inMenu(CHAT);
  if (row) await page.mouse.click(...row);
  console.log("có nút duyệt trong danh sách:", !!at, "| agent đã làm:", await ui.wait("Đã xoá xong", 4000));
} finally { await ui.close(); }
