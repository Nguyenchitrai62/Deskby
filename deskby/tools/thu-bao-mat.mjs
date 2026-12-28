// Tự tấn công thử một server Deskby đang chạy: node tools/thu-bao-mat.mjs [địa chỉ]. Chỉ gửi yêu cầu xấu, không ghi gì vào phòng nào.
import { connect } from "node:net";
import { request } from "node:http";
import { SERVER } from "./noi-bo.mjs";

const base = new URL(process.argv[2] ?? SERVER ?? "http://127.0.0.1:8790");
const ask = (path, { method = "GET", headers = {}, body } = {}) => new Promise((ok) => {
  const r = request({ agent: false, host: base.hostname, port: base.port || 80, path, method, headers: { ...(body && { "content-type": "application/json", "content-length": Buffer.byteLength(body) }), ...headers } }, (res) => {
    let text = "";
    res.on("data", (d) => { text += d; }).on("end", () => ok({ status: res.statusCode, headers: res.headers, text }));
  });
  r.on("error", (e) => ok({ status: 0, text: e.code, headers: {} }));
  r.end(body);
});
let bad = 0;
const must = (name, pass, detail = "") => { if (!pass) bad += 1; console.log(`${pass ? "đạt " : "HỎNG"} ${name}${pass ? "" : ` (${detail})`}`); };

for (const path of ["/../.env", "/..%2f.env", "/data/deskby.db", "/server.mjs", "/%2e%2e/%2e%2e/etc/passwd", "/app.js/../../.env"]) {
  const r = await ask(path);
  must(`không đọc được ${path}`, r.status === 404 && !/GEMINI|import /.test(r.text), r.status);
}
for (const path of ["/api/state", "/api/events", "/api/rooms/1", "/station/events"]) must(`${path} cần đăng nhập`, (await ask(path)).status === 401);
for (const path of ["/api/rooms", "/api/members", "/api/gemini", "/api/members/an/block", "/api/sessions/end", "/api/asks/1"]) must(`POST ${path} cần đăng nhập`, (await ask(path, { method: "POST", body: "{}" })).status === 401);
must("tên miền lạ bị từ chối", (await ask("/", { headers: { host: "xau.vn" } })).status === 421);
must("form từ trang khác bị từ chối", (await ask("/api/login", { method: "POST", headers: { "content-type": "text/plain", origin: "https://xau.vn" }, body: "{}" })).status === 415);
const page = await ask("/");
must("không cho trang khác đọc hay nhúng", !page.headers["access-control-allow-origin"] && /frame-ancestors 'none'/.test(page.headers["content-security-policy"]));
must("không khoe phần mềm đang dùng", !page.headers["x-powered-by"] && !page.headers.server);
const big = await ask("/api/login", { method: "POST", body: JSON.stringify({ code: "x".repeat(2 * 1024 * 1024) }) });
must("nội dung quá lớn bị từ chối", big.status === 413 || big.status === 0, big.status);
must("JSON hỏng không làm sập", (await ask("/api/login", { method: "POST", body: "{hỏng" })).status === 400);
must("kiểu dữ liệu lạ không làm sập", [400, 401, 404].includes((await ask("/api/ask", { method: "POST", body: JSON.stringify({ roomId: { $gt: 0 }, name: ["a"], note: 5 }) })).status));
// Chạy lại nhiều lần trong một giờ thì chính giới hạn xin vào sẽ trả 429, câu đó không tiết lộ gì.
const probes = await Promise.all([1, 2, 99999].map(async (roomId) => ask("/api/ask", { method: "POST", headers: { "cf-connecting-ip": "198.51.100.200" }, body: JSON.stringify({ roomId, name: "Người Dò" }) })));
must("dò số phòng: phòng ẩn và phòng không có trả lời như nhau", new Set(probes.filter((r) => r.status !== 429).map((r) => r.text)).size <= 1);
const slow = await new Promise((ok) => {
  const s = connect(Number(base.port || 80), base.hostname, () => s.write("POST /api/login HTTP/1.1\r\nHost: ${base.hostname}\r\n"));
  const drip = setInterval(() => s.writable && s.write("X-A: 1\r\n"), 4000);
  const t0 = Date.now();
  s.on("close", () => { clearInterval(drip); ok(Date.now() - t0); }).on("error", () => {});
  setTimeout(() => { clearInterval(drip); s.destroy(); }, 50000).unref();
});
must("gửi nhỏ giọt để chiếm kết nối thì bị ngắt", slow < 48000, `${slow} ms`);
must("vẫn sống sau tất cả", (await ask("/api/login")).status === 200);
console.log(bad ? `${bad} mục hỏng` : "tất cả đạt");
process.exitCode = bad ? 1 : 0;
