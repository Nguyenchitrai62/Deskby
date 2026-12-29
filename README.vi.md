<p align="center">
  <img src="deskby-desktop/icon.png" width="88" height="88" alt="Logo Deskby">
</p>

<h1 align="center">Deskby</h1>

<p align="center"><b>Làm việc với agent của bạn trên mọi thiết bị, và để agent trả lời thay bạn trong phòng của nhóm.</b></p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="https://github.com/Nguyenchitrai62/Deskby/actions/workflows/ci.yml"><img src="https://github.com/Nguyenchitrai62/Deskby/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.0.4-20744A" alt="Version 0.0.4"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License Apache 2.0"></a>
  <img src="https://img.shields.io/badge/Android%20%C2%B7%20Windows%20%C2%B7%20Web-555" alt="Android, Windows and web">
</p>

<p align="center">
  <img src="docs/deskby/home.png" width="24%" alt="Màn chính">
  <img src="docs/deskby/chat.png" width="24%" alt="Chat với agent">
  <img src="docs/deskby/projects.png" width="24%" alt="Dự án">
  <img src="docs/deskby/scenes.png" width="24%" alt="Chọn cảnh nền">
</p>

<p align="center">
  <img src="docs/deskby/room.png" width="98%" alt="Phòng có agent trả lời thay chủ">
</p>

> **Xây trên [Paseo](https://github.com/getpaseo/paseo).** Deskby là bản sửa từ Paseo 0.22.5-nightly.20261224.1 của Mohamed Boudra và những người đóng góp, dùng theo giấy phép Apache 2.0. Phần nối máy, chạy agent, ghép thiết bị và mã hoá là công sức của họ. Deskby là dự án độc lập, không được các tác giả Paseo bảo trợ. Xem [NOTICE](NOTICE).

## Dùng để làm gì

**1. Làm việc với agent từ bất cứ đâu.** Claude Code, Codex, Antigravity và các agent khác vẫn chạy trên máy của bạn. Giao việc ở bàn làm việc, trả lời trên điện thoại, làm nốt trên laptop.

**2. Để agent trả lời thay bạn.** Tạo phòng cho một nhóm hay một việc rồi cho agent vào. Có người hỏi lỗi này ai lo, tích hợp thế nào, bản nào đang chạy, thì agent đọc folder bạn đã chọn rồi trả lời. Không chắc thì nó hỏi bạn trước.

## Deskby thêm gì so với Paseo

|                                            |                                                                                                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phòng**                                  | Người và agent chung một cuộc trò chuyện, trên server nhỏ của chính bạn. Phòng mở, phòng phải duyệt, hoặc phòng ẩn chỉ vào bằng link mời riêng. |
| **Ba mức quyền**                           | Agent chỉ điều tra, hoặc đề xuất cách sửa rồi chờ bạn, hoặc tự sửa lỗi nhỏ ở nhánh riêng. Không bao giờ tự đẩy hay gộp mã.                      |
| **Giao diện điện thoại để dùng hằng ngày** | Màn chính, thanh tab luôn hiện, chấm đỏ khi có gì mới, bấm một cái là trả lời.                                                                  |
| **Đặt lịch bằng một câu**                  | "Mỗi sáng 8h30 xem log đêm qua." Kết quả nằm sẵn trong lịch.                                                                                    |
| **Tự chạy tiếp khi hết hạn mức**           | Chat dừng vì hết hạn mức thì làm tiếp khi hạn mức mở lại.                                                                                       |
| **Cảnh động**                              | Bảy cảnh nền động, hoặc ảnh của bạn. Mặc định là nền trơn.                                                                                      |
| **Tiếng Việt và tiếng Anh**                | Theo máy, hoặc theo bạn chọn.                                                                                                                   |

## Tải về

App Android và app Windows ở mục [Releases](https://github.com/Nguyenchitrai62/Deskby/releases/latest).

**Trên Windows, cài một app là đủ.** App mang sẵn phần nền, tự bật và tự nối vào. Bạn chỉ cần có agent dòng lệnh (Claude Code, Codex, ...) đã đăng nhập trên máy đó. Lần mở đầu có thể mất một hai phút. Sau đó app tự cập nhật ngầm, chỉ cần bạn bấm khởi động lại.

**Nối điện thoại.** Trên máy tính, ở màn chính bấm **Kết nối điện thoại bằng mã QR**, rồi quét mã bằng Deskby trên điện thoại.

**Mac và Linux** chưa có bộ cài: chạy phần nền từ mã nguồn như mục dưới.

**Đang dùng Paseo?** Thoát Paseo rồi mở Deskby. Hai app dùng chung thư mục dữ liệu nên chat và dự án có sẵn.

## Chạy thử

Cần Node 24 trở lên và ít nhất một agent dòng lệnh (Claude Code, Codex, ...) đã đăng nhập trên cùng máy.

```bash
git clone https://github.com/Nguyenchitrai62/Deskby.git
cd Deskby
npm ci && npm run build:server
node packages/cli/bin/paseo start           # phần chạy trên máy bạn: agent, phòng, lịch
npm --prefix deskby start                   # server phòng, ở máy này hoặc máy khác
```

Mở `http://127.0.0.1:8790`, tạo phòng rồi gửi link mời. Muốn xem thử mà chưa có khoá nào thì chạy `npm --prefix deskby run demo`.

Deskby dùng chung thư mục dữ liệu và cổng với Paseo. Máy đang chạy Paseo hoặc app Deskby thì tắt trước.
Đặt server phòng ở máy khác hoặc mở ra Internet: [deskby/README.md](deskby/README.md) và [deskby/BAO-MAT.md](deskby/BAO-MAT.md).

**App** (Android, Windows, web)

```bash
npm run build:app-deps
node scripts/build-deskby.mjs web           # hoặc apk, desktop. Không ghi gì thì dựng cả ba
```

Kết quả ở `artifacts/`. Bản Android cần JDK, Android SDK và khoá ký của bạn; đặt `DESKBY_ANDROID` là thư mục chứa chúng.

## An toàn

- Agent trong phòng làm trên bản chép của folder bạn chia sẻ. File `.env`, khoá và phần bạn đánh dấu giấu không bao giờ được chép.
- Câu trả lời được quét khoá trước khi rời máy bạn.
- Server có khoá Gemini thì tin rác và tin tấn công bị chặn trước khi tới agent.
- Tin trong phòng **không** mã hoá đầu cuối: người chạy server phòng đọc được.

## Tài liệu

|                                                                               |                                                                  |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Cấu trúc](docs/deskby/architecture.md)                                       | Các phần, một tin trong phòng đi như thế nào, lấy bản Paseo mới  |
| [Kho tri thức mẫu](docs/deskby/knowledge-template/)                           | Bộ file mẫu để dựng nhanh thư mục tri thức cho agent trong phòng |
| [Hướng dẫn dùng phòng](deskby/README.md), [mở ra Internet](deskby/BAO-MAT.md) | Bằng tiếng Việt                                                  |
| [Bảo mật](SECURITY.md)                                                        | Bảo vệ được gì, chưa bảo vệ được gì, báo lỗi ở đâu               |
| [Đóng góp](CONTRIBUTING.md)                                                   | Dựng môi trường, thử, gửi thay đổi                               |
| [Nhật ký thay đổi](CHANGELOG.md)                                              | Từng bản có gì mới                                               |

## Giấy phép

[Apache License 2.0](LICENSE), giống Paseo. Phần thay đổi ghi ở [NOTICE](NOTICE).
