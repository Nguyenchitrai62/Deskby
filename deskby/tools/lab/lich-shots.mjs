// Thử màn hình Lịch và thanh tự chạy tiếp: node tools/lab/lich-shots.mjs [may-tinh]
import { sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const mobile = process.argv[2] !== "may-tinh";
const ui = await open(mobile);
const menu = async () => { if (mobile) { await ui.page.mouse.click(34, 36); await sleep(900); } };
try {
  await menu();
  await ui.shot("lich-0-menu");
  await ui.click("Lịch");
  await sleep(800);
  await ui.shot("lich-1-trong");
  if (!(await ui.click("Lịch mới"))) await ui.click("Tạo lịch đầu tiên"); // chưa có lịch nào thì chỉ có nút to
  await sleep(600);
  await ui.shot("lich-2-moi");
  await ui.fill("Bạn muốn agent làm gì, khi nào?", "Mỗi sáng 8h30 xem log train đêm qua, có lỗi thì báo nguyên nhân");
  await sleep(300);
  await ui.shot("lich-3-da-viet");
  console.log("đọc đúng giờ:", await ui.wait("Mỗi ngày lúc 8:30", 2000));
  await ui.click("Tạo lịch");
  await sleep(900);
  await ui.shot("lich-4-chi-tiet");
  await ui.click("Chạy ngay");
  console.log("có kết quả:", await ui.wait("Lỗi nằm ở bước gộp nét", 20000));
  await sleep(500);
  await ui.shot("lich-5-ket-qua");
  await ui.click("Mở chat để hỏi thêm");
  await sleep(2000);
  await ui.shot("lich-6-chat");
  const boxes = await ui.page.$$("textarea");
  const seen = await Promise.all(boxes.map((e) => e.boundingBox()));
  const box = boxes[seen.findIndex(Boolean)];
  await box.click();
  await box.type("thử hết hạn mức");
  await ui.page.keyboard.press("Enter");
  if (!(await ui.wait("Tự chạy tiếp lúc", 4000))) { await ui.click("Send message"); await ui.wait("Tự chạy tiếp lúc", 8000); }
  await sleep(500);
  await ui.shot("lich-7-het-han-muc");
  await menu();
  await ui.click("Lịch");
  await sleep(900);
  await ui.shot("lich-8-dang-cho");
  if (process.argv.includes("cho")) {
    await sleep(85000);
    await ui.shot("lich-9-da-chay-tiep");
    console.log("hết chờ:", !(await ui.text()).includes("Chờ hạn mức mở lại"));
  }
} finally { await ui.close(); }
