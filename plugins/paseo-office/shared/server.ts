/**
 * Nơi tìm phòng khi máy chưa vào phòng nào. Để trống thì người mới vào bằng link mời, link đã có sẵn địa chỉ server.
 * Đã vào rồi thì theo địa chỉ server báo, không dùng dòng này.
 */
export const FIRST_SERVER = process.env.OFFICE_SERVER ?? "";
