// Nối app trên máy ảo Android vào Paseo tạm (cổng 6791) khi app đang ở màn chào. node tools/lab/noi-app.mjs
import { nodes, shell, shot, tap, text } from "./android.mjs";
import { sleep } from "./common.mjs";

if (!nodes().some((n) => /^Host$|^Máy$/.test(n.text))) await tap("Direct connection");
// Bàn phím hiện lên thì ô nhập đổi chỗ, nên tìm lại trước mỗi ô.
for (const [i, value] of [[0, "127.0.0.1"], [1, "6791"]]) {
  const box = nodes().filter((n) => /EditText/.test(n.cls))[i];
  shell(`input tap ${Math.round(box.x)} ${Math.round(box.y)}`);
  await sleep(500);
  shell("input keyevent KEYCODE_MOVE_END; for i in 1 2 3 4 5 6 7 8 9 10 11 12; do input keyevent 67; done");
  shell(`input text ${value}`);
}
await tap("Connect", { exact: true });
await sleep(6000);
shot("noi-xong");
console.log(text().slice(0, 700));
