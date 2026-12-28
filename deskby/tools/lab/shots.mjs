// Đi qua các màn hình Deskby như người dùng thật và chụp lại: node tools/lab/shots.mjs [may-tinh]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LAB, sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const speak = (who, text) => writeFileSync(join(LAB, "noi.json"), JSON.stringify({ who, text, at: Date.now() }));
const mobile = process.argv[2] !== "may-tinh";
const ui = await open(mobile);
try {
  if (mobile) { await ui.page.mouse.click(34, 36); await sleep(900); await ui.shot("0-menu"); }
  await ui.click("Deskby");
  await sleep(900);
  if ((await ui.text()).includes("Dán link đồng nghiệp")) {
    await ui.shot("1-vao");
    await ui.fill("Link mời", readFileSync(join(LAB, "vao.txt"), "utf8"));
    await ui.click("Vào phòng");
  }
  await ui.wait("Server model");
  await ui.shot("2-phong");
  await ui.click("Thêm phòng");
  await ui.shot("3-them");
  await ui.escape();
  await ui.click("Phòng Server model");
  await ui.wait("chốt với bên khách");
  await ui.fill("Tin nhắn", "Để mình xem, chắc là 0.69.9");
  await ui.click("Gửi");
  await ui.fill("Tin nhắn", "@");
  await sleep(300);
  await ui.shot("4-goi-agent");
  await ui.fill("Tin nhắn", "@agent-binh server chạy bản nào?");
  await ui.click("Gửi");
  await ui.wait("đang xem...");
  await ui.shot("5-dang-xem");
  await ui.wait("(agent thử)");
  speak("cuong", "@agent-an merge giúp mình MR này");
  await ui.wait("cần bạn trả lời", 9000);
  await sleep(400);
  await ui.shot("6-quyet");
  await ui.click("Thông tin phòng");
  await sleep(400);
  await ui.shot("7-thong-tin");
  await ui.escape();
  await ui.click("Mời vào phòng");
  await sleep(300);
  await ui.click("Link cho một người");
  await sleep(600);
  await ui.shot("8-moi");
  await ui.escape();
  if (mobile) { await ui.click("Các phòng"); await ui.shot("9-phong-sau"); }
  await ui.click("Agent của tôi");
  await sleep(400);
  await ui.shot("10-agent");
} finally {
  await ui.close();
}
