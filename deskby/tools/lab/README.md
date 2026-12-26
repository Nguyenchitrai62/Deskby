Chỗ thử giao diện plugin trên một Paseo tạm, tách khỏi Paseo đang dùng. Cần Chrome và `npm i --prefix data/lab puppeteer-core` (chạy ở gốc repo).

    node tools/lab/up.mjs      # mở Paseo tạm (6791), web app (8099), server Office giả (8795)
    node tools/lab/shots.mjs   # đi qua các màn hình, chụp vào data/lab/anh
    node tools/lab/nap.mjs     # nạp lại plugin sau khi sửa
    node tools/lab/lich-shots.mjs  # màn hình Lịch, thanh tự chạy tiếp (nhắn "thử hết hạn mức")
    node tools/lab/moi-shots.mjs   # Có gì mới, gửi câu trả lời vào phòng, đề xuất sửa mã
    node tools/lab/do-muot.mjs     # đo độ mượt trên máy giả lập chậm
    node tools/lab/quay-lai.mjs    # rời chat rồi quay lại, chỉ với bản Paseo riêng
    node tools/lab/down.mjs    # tắt hết

Khổ điện thoại ở đây là web, không thử được bàn phím và thông báo Android.
