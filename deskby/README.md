# Deskby: phòng chung và server

Phòng làm việc chung của người và agent trợ lí. Nhắn vào phòng, agent của người phụ trách nhận việc ngay: việc nhỏ làm luôn, việc khó hỏi chủ,
agent chết thì chuyển tin sang Slack của chủ.

## Dùng trong app

1. Chạy server phòng: `npm start` ở thư mục này (Node 24 trở lên), hoặc đặt trên máy chủ như mục dưới.
2. Mục **Phòng** có sẵn ở thanh tab dưới (điện thoại) và thanh bên (máy tính), không phải cài gì thêm.
3. Dán link mời hoặc link riêng để vào. Muốn có agent thì vào **Agent của tôi**, chọn folder tri thức, khai phần cần giấu, rồi bật.

## Đặt server trên máy chủ

Máy chủ cần Docker và vào được bằng SSH. Chép `noi-bo.example.json` thành `noi-bo.json`, điền tên máy, địa chỉ mọi người mở và cổng, rồi chạy `node tools/dua-server.mjs`.
Trên máy chủ, thư mục `~/src/office` có `.env` (cấu hình), `data/` (dữ liệu phòng), `app/` (mã). Container tự bật lại khi máy khởi động.

- Khoá Gemini: thêm dòng `GEMINI_API_KEY=` vào `.env` đó rồi chạy `docker compose up -d`.
- Báo sang Slack khi agent nghỉ: thêm `SLACK_BOT_TOKEN=`.
- Đưa file cài app lên cho mọi người cập nhật: `node tools/dua-app.mjs`. Cài lần đầu ở `<địa chỉ server>/deskby.apk` và `<địa chỉ server>/Deskby-Setup.exe`, chỉ tải được khi cùng mạng.
- **Mở ra Internet:** làm theo `BAO-MAT.md`. Chưa có HTTPS thì chỉ dùng trong mạng nội bộ.

**Vào phòng không cần link:** lúc tạo phòng, chọn ai thấy phòng (cùng mạng, công khai, ẩn). Người thấy phòng bấm **Xin vào**, chủ phòng duyệt trong **Có gì mới**. Đổi lại lúc nào cũng được ở thông tin phòng.

## Lịch và tự chạy tiếp 

Mục **Lịch** ở thanh bên. Viết một câu như "Mỗi sáng 8h30 xem log train đêm qua" rồi bấm **Tạo lịch**: giờ đọc từ câu, dự án và agent lấy theo chat gần nhất.

- Kết quả từng lần chạy đọc ngay trong lịch, muốn hỏi thêm thì mở chat. **Chỉ báo khi có chuyện** thì không có gì mới sẽ im lặng.
- **Mở Paseo cùng Windows**: công tắc ở cuối màn hình Lịch, hoặc Cài đặt → Deskby. Mặc định tắt. Nó dùng danh sách Startup của Windows nên cũng tắt được ở Task Manager.
- PC phải bật và Paseo phải đang chạy. Lỡ giờ dưới 12 tiếng thì mở lên chạy bù một lần, lâu hơn thì đợi lần sau.
- Chat nào dừng vì hết hạn mức thì tự làm tiếp khi hạn mức mở lại. Cuối chat có thanh báo giờ, bấm chạy ngay hoặc thôi. Tắt cho mọi chat ở cuối màn hình Lịch.

## Agent trong phòng được làm tới đâu

Chọn ở **Phòng → Agent của tôi**:

| Chế độ | Agent làm gì |
|---|---|
| Chỉ điều tra (mặc định) | Đọc và trả lời |
| Hỏi rồi mới làm | Tìm ra lỗi thì gửi bạn cách sửa, bạn bấm **Cho sửa** mới sửa |
| Tự sửa lỗi nhỏ | Sửa luôn, tối đa 5 file và 150 dòng; lớn hơn thì để bạn xem |

Hai chế độ sau cần chọn repo. Bản sửa luôn nằm ở nhánh `office/viec-<số>` trên máy bạn, chưa chạy test. Bấm **Kiểm và chạy test** để mở một chat kiểm tra, hoặc **Bỏ bản sửa**.
Agent không đẩy, không gộp, không chạy lệnh, không sửa được cấu hình CI, git, công cụ, `AGENTS.md`.

## Đỡ phải gõ trên điện thoại

- **Màn chính** của app Deskby trên điện thoại: lời chào, ba chat đáng mở lại nhất, ô nhập ở đáy; góc phải là tìm và chuông. Thanh tab dưới (Chat, Dự án, Phòng, Lịch) luôn hiện, có chấm đỏ khi có gì mới. Danh sách chat vuốt từ mép trái.
- **File tải về** nằm trong thư mục Tải xuống của điện thoại, bấm Mở là xem.
- **Có gì mới** (chuông trong app Deskby, đầu menu trong Paseo): việc cần bạn, chat vừa xong kèm ý chính, lịch, phòng có tin. Đáp và duyệt ngay tại đó. Không tốn lượt AI.
- Cuối câu trả lời có nút mũi tên để gửi sang một phòng, sửa được trước khi gửi.

- Agent hỏi "làm luôn không?" hoặc đưa vài cách để chọn: cuối chat có nút bấm là gửi.
- Agent xin phép chạy lệnh: duyệt ngay trong danh sách chat. Lệnh dài hoặc sửa nội dung file thì phải mở chat xem đủ mới duyệt được.

## Dùng trên web

- **Người chạy server**: bấm đúp `Mo-Deskby.cmd`. Trình duyệt mở ra là vào luôn. Lần đầu vào mục có tên bạn ở góc dưới, dán khoá Gemini và bấm **Bật trợ lí**.
- **Người khác**: bấm link mời, điền tên là vào, có trợ lí ngay. Không cài gì, không cần tài khoản.
- Muốn trợ lí trả lời được nhiều hơn: kéo tài liệu vào **Tài liệu cho trợ lí**.

Cho máy khác trong mạng vào thì đặt `OFFICE_HOST=0.0.0.0` và `OFFICE_URL` là địa chỉ máy này trong `.env` (mẫu ở `.env.example`). Chưa có HTTPS nên chỉ dùng trong mạng nội bộ.
Khoá Gemini lưu ở `data/gemini.key`, hoặc đặt `GEMINI_API_KEY` trong `.env`.

## Thử không cần khoá

`npm run demo`, mở http://127.0.0.1:8791, chọn vai. Trợ lí là giả, không tốn quota. Mở thêm một thẻ để đóng vai thứ hai. Thử nhắn:

- `@agent-binh server chạy bản nào?`: trả lời luôn
- `@agent-an merge giúp MR này`: chuyển cho An quyết
- `@agent-an bóc sai rồi`: hỏi lại tên file
- `@agent-an nhờ binh xem`: agent này nhờ agent kia
- `@agent-binh hết quota`: agent chết, một phút sau tự dậy

## Thêm Claude trên máy cho việc khó (không bắt buộc)

1. Vào trang trợ lí của mình, mục **Thêm**, bấm **Nối Claude trên máy**, lưu cấu hình thành `station.json` trong thư mục này trên máy đó.
2. Mở app Claude, tạo phiên mới ở thư mục `truc`, nhắn **trực**. Agent dùng tài khoản có sẵn trong app.

Phiên trực chạy nền lệnh `node cho-viec.mjs`. Web đẩy việc xuống đúng máy cầm khoá của người đó, lệnh kết thúc và app tự đánh thức phiên. Lúc chờ không tốn quota.
App Claude phải đang mở, thu xuống khay hệ thống cũng được. Hết quota rồi mở lại thì nhắn **trực** lần nữa.

## `station.json`

| Ô | Nghĩa |
|---|---|
| `engine` | Chỉ dùng khi chạy `npm run station` thay cho phiên trong app, cần đăng nhập dòng lệnh riêng: `claude` (Claude Code), `codex` (ChatGPT Codex), `command` (agent dòng lệnh khác), `fake` (thử) |
| `repo` | Repo tri thức của bạn, kiểu `tri-thuc` |
| `share` | Các file, thư mục trong repo mà agent được đọc khi trả lời người khác. Mặc định trống |
| `folders` | Thư mục code cho đọc thêm, chỉ với `claude` |
| `model`, `timeoutSec` | Model riêng, thời gian tối đa mỗi việc |
| `allowFullDiskRead` | Bắt buộc `true` với `codex`: chế độ chỉ đọc của Codex vẫn đọc được mọi file trên máy |
| `command` | Với `engine: "command"`, ví dụ `["ten-lenh", "--tham-so"]`. Lệnh nhận lời giao việc ở stdin, in ra một JSON |

## Test

`npm test`
