// Phát bản web của app Paseo. Đặt LAB_APP để thử bản tự sửa.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { LAB, PORTS } from "./common.mjs";

const dir = process.env.LAB_APP || join(LAB, "app-rieng");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".woff2": "font/woff2", ".wasm": "application/wasm", ".svg": "image/svg+xml" };
createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = join(dir, path === "/" ? "index.html" : path);
  let body;
  try { body = await readFile(file); } catch { file = join(dir, "index.html"); body = await readFile(file); }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  res.end(body);
}).listen(PORTS.web, "127.0.0.1");
