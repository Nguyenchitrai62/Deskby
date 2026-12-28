# Mở server phòng ra Internet

Server chạy trong mạng nội bộ thì ai cùng mạng cũng vào được trang. Muốn người ở ngoài dùng thì đi qua một tunnel có HTTPS, đừng mở cổng thẳng ra Internet.

## Các bước (ví dụ với Cloudflare Tunnel)

1. Tạo public hostname, trỏ về `http://<máy chủ>:8790`.
2. Trên máy chủ, sửa trong `~/src/deskby/.env`: `OFFICE_URL=https://ten-mien-cua-ban`. Chưa sửa dòng này thì server từ chối tên miền mới (lỗi 421), nên không sợ mở nhầm.
3. Chạy `docker compose up -d --force-recreate` ở thư mục đó.
4. Kiểm: `node tools/thu-bao-mat.mjs http://<máy chủ>:8790` (từ trong mạng), rồi mở tên miền bằng 4G. Phải thấy trang Deskby, và chỉ thấy phòng công khai.

App của mọi người tự chuyển sang địa chỉ mới.

**Nên thêm:**

- `OFFICE_PROXY` là địa chỉ của chính máy chủ và các container trên đó, ví dụ `192.168.1.10,172.`. Đi qua các địa chỉ này thì không được tính là "cùng mạng".
- `OFFICE_LAN_IP=<địa chỉ Internet của mạng bạn>`. Có dòng này thì người trong mạng vào bằng tên miền vẫn tính là cùng mạng với người vào thẳng.
- Trong Cloudflare: bật Always Use HTTPS. Không bật cache cho tên miền này.

## Ai thấy và vào được gì

| Phòng | Ai thấy | Vào bằng cách nào |
|---|---|---|
| Cùng mạng | Người chung mạng với chủ phòng lúc chọn | Xin, chủ phòng duyệt |
| Công khai | Ai mở được trang | Xin, chủ phòng duyệt |
| Ẩn | Không ai; hỏi thẳng số phòng cũng nhận câu trả lời như phòng không có | Chỉ bằng link mời |

Link mời là lời duyệt sẵn: ai có link là vào được, tới khi hết hạn hoặc bị huỷ.
Hai điện thoại dùng 4G cùng nhà mạng có thể chung một địa chỉ Internet nên có thể thấy phòng "cùng mạng" của nhau. Vẫn phải được duyệt mới vào. Phòng kín thì để Ẩn.

## Server chặn những gì

- **Mạo danh mạng nội bộ**: chỉ tin địa chỉ do tunnel trên chính máy chủ báo. Tự ghi địa chỉ giả thì mất quyền cùng mạng.
- **Dò khoá**: sai 15 lần trong 10 phút thì nơi đó bị ngừng trả lời; ghi vào log. Khoá dài 192 bit, lưu dạng băm.
- **Gọi dồn**: giới hạn theo địa chỉ, theo người, theo số luồng đang mở; yêu cầu gửi nhỏ giọt bị ngắt sau 30 giây; nội dung tối đa 1 MB.
- **Trang web khác lợi dụng trình duyệt**: không cho đọc chéo, không cho nhúng khung, chỉ nhận JSON, chỉ nhận đúng tên miền đã khai.
- **Người lạ**: chưa được duyệt thì chưa có tài khoản. Xin tối đa 6 lần mỗi giờ; bị từ chối thì 24 giờ sau mới xin lại được. Không trùng tên người đã có.
- **Cạn khoá Gemini**: mỗi người tối đa 300 lượt kiểm tra một ngày, cả server 3000. Quá mức thì tin chuyển cho chủ tự xem.
- **Phiên**: bỏ không 60 ngày thì hết hạn. Chủ đăng xuất được mọi nơi khác; quản trị chặn được một người khỏi cả server.
- **Agent**: Gemini chặn tin tấn công, agent chỉ đọc bản đã che khoá, sửa mã phải do chính chủ bấm đồng ý trên máy của họ.
- **Container**: không có quyền root, ổ đĩa chỉ đọc trừ `data/`, giới hạn bộ nhớ và số tiến trình. Sao lưu mỗi ngày vào `data/sao-luu`, giữ 7 bản.

## Điều còn phải để ý

- Ai vào được tài khoản chạy server trên máy chủ thì đọc được dữ liệu phòng và khoá Gemini.
- Tên người vào phòng do họ tự khai, chưa có đăng nhập một lần (SSO). Nhìn tên và lời nhắn trước khi duyệt.
- Tin nhắn không mã hoá đầu cuối: server đọc được, và nội dung cần kiểm tra được gửi cho Gemini sau khi che khoá.
- Bộ cài Windows chưa có chữ ký số.
