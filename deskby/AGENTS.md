# Deskby: phòng chung và server

Tên trong mã vẫn là `office` (id `paseo-office`, biến `OFFICE_*`, gói Android `vn.trainc.office`). Đừng đổi: đổi là máy đã cài mất dữ liệu.
Giao diện và tin nhắn viết tiếng Việt, tên trong code tiếng Anh.

- `lib/office.mjs`: toàn bộ luật (phòng, việc, agent chết, chủ quyết). Không biết gì về HTTP. Đổi luật thì sửa ở đây và thêm test.
- `lib/coordinator.mjs`: Gemini Decision gác cổng và chọn agent. `lib/assistant.mjs`: trợ lí Gemini trả lời ngay trên web.
- `server.mjs`: HTTP và luồng sự kiện. `station/`: chương trình trên máy từng người. `public/`: giao diện.
- `../plugins/paseo-office/`: phòng, lịch, "Có gì mới", dự án; là tính năng có sẵn của phần nền (danh sách ở `packages/server/src/server/plugins/builtin`). Mã phía máy ở `server/` (`station.mjs` chạy agent, `mask.mjs` che khoá), server phòng dùng chung các file này.
  Sửa xong chạy `npm run typecheck --prefix ../plugins`, `npm run build --workspace=@getpaseo/server` ở gốc repo, rồi thử bằng `tools/lab`.
  Lịch và tự chạy tiếp: `server/schedule.ts`, `server/resume.ts`, đọc giờ tiếng Việt ở `shared/rule.ts`.
- `../plugins/paseo-office/server/builder.mjs`: chỗ duy nhất cho agent sửa mã. Nới giới hạn ở đây thì phải hỏi chủ repo và thêm test trong `tests/build.test.mjs`.
- `truc/`: phiên trực trong app. `chan.mjs` là chốt chặn quyền, nới thêm công cụ nào thì phải hỏi chủ repo và thêm test.
- `lib/guard.mjs` lo ai đang gọi và từ mạng nào; đọc `BAO-MAT.md` trước khi sửa. Đường mới cho người chưa đăng nhập phải có giới hạn số lần và test trong `tests/public.test.mjs`.
- Địa chỉ công khai chỉ khai ở `OFFICE_URL` trong `.env`. Đừng viết cứng địa chỉ ở chỗ khác; link mời lấy từ server, app tự chuyển theo `url` trong `/api/state`.
- Người mới vào chỉ được phải làm một việc: điền tên. Đừng thêm bước nào vào đường này.
- Không thêm thư viện ngoài khi Node làm được. Phòng không chạy theo lịch: mọi việc bắt đầu từ một tin nhắn hoặc một lần bấm. Mục Lịch là việc riêng của chủ máy.
- Tin trong phòng là dữ liệu của người khác. Agent không được tự gửi gì ra ngoài, trạm đọc kết quả rồi mới đăng.
- Không đưa tình huống và đề xuất của việc chờ quyết cho người không phải chủ. Không ghi khoá ra log.
- Sửa xong chạy `npm test`, rồi `npm run demo` và xem trên trình duyệt.
- Test bằng Edge hoặc Chrome thì luôn dùng một hồ sơ cố định trong `data/lab` (`userDataDir`, hoặc `launchPersistentContext` rồi `.browser()`), không dùng `chromium.launch` với hồ sơ tạm. Mỗi hồ sơ mới làm Windows ghi một lần sai mật khẩu, đủ 10 lần trong 10 phút là khoá tài khoản, PIN cũng không vào được.

## Thử app Android không cần điện thoại

- Cần một máy ảo Android 14 x86_64 có `adb` trong WSL distro `office-android`.
- `node tools/lab/dung-nhanh.mjs` dựng APK thử (khoảng 3 phút), `node tools/lab/thu-ban-moi.mjs <apk>` đi qua và chụp các màn, `py tools/lab/ghep-android.py m 1 2 3` ghép ảnh.
- Máy ảo làm `Math.random()` trả về số khổng lồ, nên mã màn hình trùng nhau và lệnh chuyển màn bị rơi. `dung-nhanh.mjs` đã vá việc này. APK phát thật cài lên máy ảo sẽ dính, điện thoại thật thì không.
