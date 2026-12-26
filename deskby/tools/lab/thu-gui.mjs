// Gõ rồi bấm gửi nhiều kiểu trên máy ảo, đếm lần không ăn: node tools/lab/thu-gui.mjs (đang mở sẵn một chat)
import { nodes, shell, shot } from "./android.mjs";
import { sleep } from "./common.mjs";
const find = (re) => nodes().filter((n) => re.test(n.text)).at(-1);
const cases = { "một dòng": "xin%schao", "dài nhiều dòng": Array(26).fill("dong%schu%sdai").join("%s"), "ngón tay hơi trượt": "truot%stay", "đóng bàn phím rồi gửi": "dong%sban%sphim" };
for (const [name, text] of Object.entries(cases)) {
  const box = nodes().filter((n) => /EditText/.test(n.cls)).at(-1);
  if (!box) { console.log("không thấy ô nhập"); break; }
  shell(`input tap ${box.x} ${box.y}; sleep 1; input text ${text}; sleep 1`);
  if (name.startsWith("đóng")) shell("input keyevent 4; sleep 1");
  const send = find(/^(Send|Gửi|Interrupt|Queue)/i);
  shot(`gui-${Object.keys(cases).indexOf(name)}`);
  if (!send) { console.log(name, ": không thấy nút gửi", nodes().map((n) => n.text).slice(-14).join(" | ")); continue; }
  const [x, y] = [Math.round(send.x), Math.round(send.y)];
  shell(name.startsWith("ngón") ? `input swipe ${x} ${y} ${x - 9} ${y + 7} 90` : `input tap ${x} ${y}`);
  await sleep(2500);
  const left = nodes().filter((n) => /EditText/.test(n.cls)).at(-1)?.text ?? "";
  console.log(name, `[${send.text}] ở ${x},${y}:`, /dong|chao|truot/.test(left) ? `KHÔNG ĂN, còn "${left.slice(0, 30)}"` : "đã gửi");
  if (/dong|chao|truot/.test(left)) break;
}
