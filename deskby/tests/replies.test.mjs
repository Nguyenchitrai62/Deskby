import assert from "node:assert/strict";
import { test } from "node:test";
import { gist, suggestReplies } from "../../plugins/paseo-office/shared/replies.ts";

const labels = (s) => suggestReplies(s).map((r) => r.label);

test("agent xin làm thì gợi ý Làm đi", () => {
  assert.deepEqual(labels("Lỗi ở `merge.py`.\n\nBạn muốn mình sửa luôn không?"), ["Làm đi", "Khoan, nói kĩ hơn"]);
  assert.equal(labels("Xong rồi. Tôi đẩy lên nhánh agent nhé?")[0], "Làm đi");
  assert.equal(labels("Found it.\n\nWant me to fix this?")[0], "Go ahead");
});

test("nhiều lựa chọn thì mỗi lựa chọn một nút, gửi kèm nội dung để khỏi nhầm", () => {
  const r = suggestReplies("Có 2 cách:\n\n1. **Sửa bước gộp nét**, nhanh nhưng tạm\n2. Viết lại\n\nBạn chọn cách nào?");
  assert.deepEqual(r.map((x) => x.label), ["1. Sửa bước gộp nét, nhanh như…", "2. Viết lại", "Theo bạn đề xuất"]);
  assert.equal(r[0].text, "Chọn 1: Sửa bước gộp nét, nhanh nhưng tạm");
});

test("không phải câu xin làm thì không gợi ý", () => {
  for (const s of ["Đã xong.", "Server có bị đầy ổ không?", "Bạn đã thử chưa?", "Vì sao lỗi? Do tràn số.\n\nĐã sửa.\n\nTest đạt.\n\nĐã đẩy.\n\nHết.", "Bạn chọn cách nào?", ""]) assert.deepEqual(labels(s), [], s);
});

test("ý chính: bỏ tiêu đề, bảng, mã; câu mở đầu quá ngắn thì lấy thêm đoạn sau", () => {
  assert.equal(gist("## Kết quả\n\nĐã sửa xong **lỗi gộp nét** ở `merge.py`, 3 trang thử đều đúng, không trang nào lệch.\n\n| a | b |"), "Đã sửa xong lỗi gộp nét ở merge.py, 3 trang thử đều đúng, không trang nào lệch.");
  assert.equal(gist("Xong rồi.\n\n```\ncode\n```\n\nTest đạt."), "Xong rồi. Test đạt.");
  assert.equal(gist("Mình đã xem.\n\nKết quả:\n\n- Lỗi ở bước gộp nét\n- Đã thử 3 trang"), "Mình đã xem. Kết quả: - Lỗi ở bước gộp nét - Đã thử 3 trang");
  assert.ok(gist("từ ".repeat(300)).length <= 261);
  assert.equal(gist(""), "");
});
