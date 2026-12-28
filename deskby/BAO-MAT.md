# Mở server phòng ra Internet

Cách dựng server: [hosting](../docs/deskby/hosting.md). Muốn người ở ngoài dùng thì đi qua một tunnel có HTTPS, đừng mở cổng thẳng ra Internet.

## Các bước (ví dụ với Cloudflare Tunnel)

1. Đặt `DESKBY_PASSWORD` trong `.env` rồi `docker compose up -d`. Chưa có mật khẩu thì server chỉ nhận địa chỉ IP, tên miền bị từ chối (lỗi 421), nên không sợ mở nhầm.
2. Tạo public hostname, trỏ về `http://<máy chủ>:8790`. Đổi tên miền thì chỉ sửa ở tunnel.
3. Kiểm: `node tools/thu-bao-mat.mjs http://<máy chủ>:8790` (từ trong mạng), rồi mở tên miền bằng 4G.

**Nên thêm:**

- `DESKBY_URL=https://ten-mien-cua-ban` nếu muốn chỉ nhận đúng một tên miền, và để app của mọi người tự chuyển sang tên đó.
- `DESKBY_PROXY` chỉ cần khi tunnel chạy ở máy khác: ghi địa chỉ máy đó. Thiếu thì server không biết địa chỉ thật của người vào, mọi người bị tính chung một giới hạn.
- Trong Cloudflare: bật Always Use HTTPS. Không bật cache cho tên miền này.

## Ai thấy và vào được gì

| Phòng | Ai thấy | Vào bằng cách nào |
|---|---|---|
| Mở | Ai có tài khoản trên máy chủ | Bấm Vào. Agent chỉ trả lời, không đọc và không sửa mã |
| Duyệt (mặc định) | Ai có tài khoản trên máy chủ | Xin, admin phòng duyệt |
| Ẩn | Chỉ người trong phòng; hỏi thẳng số phòng cũng nhận câu trả lời như phòng không có | Chỉ bằng link mời |

Link mời dùng một lần, cho một người, sống 7 ngày. Người bị mời ra không tự vào lại được, tới khi admin phòng bỏ chặn.

## Tài khoản

- Mỗi thiết bị giữ một khoá riêng, không hết hạn, xoá từng cái được. Tối đa 5 thiết bị.
- Thêm thiết bị cần hai việc: mã dùng một lần sống 10 phút, và bấm đồng ý ở thiết bị cũ. Lộ mã thôi thì chưa vào được.
- Gộp hai tài khoản cần cả hai bên bấm đồng ý, và có bản sao lưu ngay trước đó.
- Mật khẩu máy chủ chỉ hỏi khi tạo tài khoản. Đổi mật khẩu không đuổi ai ra.

## Server chặn những gì

- **Giả địa chỉ**: chỉ tin địa chỉ do tunnel trên chính máy chủ báo.
- **Dò khoá**: sai 15 lần trong 10 phút thì nơi đó bị ngừng trả lời; ghi vào log. Khoá dài 192 bit, lưu dạng băm.
- **Gọi dồn**: giới hạn theo địa chỉ, theo người, theo số luồng đang mở; yêu cầu gửi nhỏ giọt bị ngắt sau 30 giây; nội dung tối đa 1 MB.
- **Trang web khác lợi dụng trình duyệt**: không cho đọc chéo, không cho nhúng khung, chỉ nhận JSON, chưa đặt mật khẩu thì chỉ nhận địa chỉ IP.
- **Người lạ**: không có mật khẩu máy chủ thì không tạo được tài khoản, không thấy gì. Sai mật khẩu 10 lần trong 10 phút thì bị ngừng. Mỗi địa chỉ tạo tối đa 20 tài khoản một giờ.
- **Cạn khoá Gemini**: mỗi người tối đa 300 lượt kiểm tra một ngày, cả server 3000. Quá mức thì tin chuyển cho chủ tự xem.
- **Phiên**: khoá thiết bị thu hồi được từng cái. Admin phòng chặn được một người khỏi phòng, quản lý tổng chặn được khỏi cả server.
- **Agent**: Gemini chặn tin tấn công, agent chỉ đọc bản đã che khoá, sửa mã phải do chính chủ bấm đồng ý trên máy của họ.
- **Container**: bỏ hết quyền đặc biệt của root, ổ đĩa chỉ đọc trừ `/data`, giới hạn bộ nhớ và số tiến trình. Sao lưu mỗi ngày vào `/data/sao-luu`, giữ 7 bản; nên chép thêm một bản ra máy khác.

## Điều còn phải để ý

- Ai vào được tài khoản chạy server trên máy chủ thì đọc được dữ liệu phòng và khoá Gemini.
- Tên người vào phòng do họ tự khai, chưa có đăng nhập một lần (SSO). Nhìn tên và lời nhắn trước khi duyệt.
- Tin nhắn không mã hoá đầu cuối: server đọc được, và nội dung cần kiểm tra được gửi cho Gemini sau khi che khoá.
- Mở bằng `http://` thì khoá thiết bị và tin nhắn đi qua mạng không mã hoá. Ra Internet phải có HTTPS.
- Bộ cài Windows chưa có chữ ký số.
