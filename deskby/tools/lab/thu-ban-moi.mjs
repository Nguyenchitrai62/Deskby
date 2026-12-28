// Cài file app rồi đi qua các màn chính trên máy ảo Android, chụp từng bước: node tools/lab/thu-ban-moi.mjs <file.apk>
import { install, shell, shot } from "./android.mjs";
import { sleep } from "./common.mjs";

const step = async (name, command, wait = 2) => { shell(`${command}; sleep ${wait}`); shot(`m-${name}`); };
const tap = (x, y) => `input tap ${x} ${y}`, BACK = "input keyevent 4";
if (process.argv[2]) console.log(install(process.argv[2]).trim());
await step(1, "logcat -c; am force-stop vn.trainc.deskby; monkey -p vn.trainc.deskby 1 > /dev/null 2>&1", 9);
await step(2, tap(405, 2200)); // Dự án
await step(3, tap(675, 2200)); // Phòng
await step(4, tap(540, 480)); // vào phòng đầu
await step(5, tap(135, 2200)); // về Chat
await step(6, tap(400, 1050), 4); // chat gần đây nhất
await step(7, tap(675, 2200)); // qua Phòng: đúng phòng đang mở dở
await step(8, tap(135, 2200), 3); // về Chat: đúng chat đang mở dở
await step(9, tap(450, 2010), 3); // gõ: bàn phím và ô nhập đầy đủ
await step(10, BACK); // đóng bàn phím: ô nhập về một dòng
await step(11, tap(95, 165)); // danh sách chat
shell(BACK); await sleep(800);
await step(12, BACK); // từ chat về màn chính
console.log(shell("logcat -d | grep -E 'ReactNativeJS|FATAL' | grep -v 6767 | cut -c34-300 | tail -8"));
