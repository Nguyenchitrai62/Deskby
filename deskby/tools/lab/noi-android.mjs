// Cầu nối một kết nối từ WSL sang Paseo tạm trên Windows, do socat gọi: node noi-android.mjs <cổng>
import { connect } from "node:net";
const s = connect(Number(process.argv[2]), "127.0.0.1");
process.stdin.pipe(s);
s.pipe(process.stdout);
s.on("error", () => process.exit(1)).on("close", () => process.exit(0));
