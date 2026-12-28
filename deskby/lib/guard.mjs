// Lớp ngoài cùng của server: ai đang gọi, từ mạng nào, có gọi dồn quá không. Viết cho lúc mở ra Internet qua Cloudflare Tunnel.
import { readFileSync } from "node:fs";
import { isIP } from "node:net";

const FORWARDED = ["cf-connecting-ip", "cf-ray", "x-forwarded-for", "x-real-ip", "forwarded", "x-forwarded-host"];
const plain = (ip = "") => ip.replace(/^::ffff:/i, "");
const isLoopback = (ip) => ip === "::1" || ip.startsWith("127.");
const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd][0-9a-f]{2}:|fe80:)/i.test(ip);

/** Trong container, mọi thứ đi qua chính máy chủ (tunnel, dịch vụ khác) đều mang địa chỉ cổng ra mặc định, dù cổng đó cũng là IP nội bộ. */
export function defaultGateway(table = () => readFileSync("/proc/net/route", "utf8")) {
  try {
    const row = table().split("\n").map((l) => l.trim().split(/\s+/)).find((c) => c[1] === "00000000" && c[2] !== "00000000");
    return row ? row[2].match(/../g).reverse().map((x) => parseInt(x, 16)).join(".") : null;
  } catch { return null; }
}

/**
 * @param {{ publicUrl?: string | null, anyHost?: boolean, gateway?: string | null, proxies?: string[], now?: () => number }} options
 * `anyHost`: chưa khai địa chỉ công khai thì tên miền nào trỏ tới cũng nhận. Chỉ bật khi có mật khẩu máy chủ, vì trang web lạ mượn
 * được trình duyệt của người trong mạng thì vẫn không có mật khẩu, và phiên đăng nhập không đi theo tên miền khác.
 * `proxies`: địa chỉ của chính máy chủ và các container trên đó; tận cùng bằng dấu chấm là cả dải.
 */
export function createGuard({ publicUrl = null, anyHost = false, gateway = null, proxies = [], now = Date.now } = {}) {
  const publicHost = publicUrl ? new URL(publicUrl).host.toLowerCase() : null;
  const middle = (ip) => ip === gateway || proxies.some((p) => (p.endsWith(".") ? ip.startsWith(p) : ip === p));
  const buckets = new Map();
  let swept = 0;

  function client(req) {
    const socket = plain(req.socket.remoteAddress);
    const forwarded = FORWARDED.some((h) => req.headers[h]);
    const proxy = isLoopback(socket) || middle(socket);
    if (forwarded) {
      // Chỉ tin địa chỉ do tunnel trên chính máy này báo; người khác tự ghi thì coi như người lạ, theo địa chỉ thật của kết nối.
      const claimed = plain(String(req.headers["cf-connecting-ip"] ?? "").trim());
      const ip = proxy && isIP(claimed) ? claimed : socket;
      return { ip, lan: false, https: proxy && req.headers["x-forwarded-proto"] === "https" };
    }
    // Đi qua máy chủ mà không khai địa chỉ thật thì không biết là ai: không cho hưởng quyền cùng mạng.
    const lan = isLoopback(socket) || (isPrivate(socket) && !middle(socket));
    return { ip: socket, lan, https: false };
  }

  /** Chặn trang web lạ mượn trình duyệt của người trong công ty để đọc Deskby (DNS rebinding), và tên miền chưa khai. */
  function hostAllowed(req) {
    const host = String(req.headers.host ?? "").toLowerCase();
    const name = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
    return host === publicHost || (anyHost && !publicHost && /^[a-z0-9.-]+$/.test(name)) || name === "localhost" || isIP(name) !== 0;
  }

  /** true nếu còn trong mức cho phép: tối đa `max` lần mỗi `windowMs` cho một khoá. */
  function allow(key, max, windowMs) {
    const at = now();
    if (at - swept > 60_000) {
      swept = at;
      for (const [k, b] of buckets) if (b.until <= at) buckets.delete(k);
    }
    let bucket = buckets.get(key);
    if (!bucket || bucket.until <= at) buckets.set(key, (bucket = { count: 0, until: at + windowMs }));
    bucket.count += 1;
    return bucket.count <= max;
  }

  /** Đã chạm mức chưa, mà không tính thêm một lần. */
  function full(key, max) {
    const bucket = buckets.get(key);
    return !!bucket && bucket.until > now() && bucket.count >= max;
  }
  return { client, hostAllowed, allow, full };
}
