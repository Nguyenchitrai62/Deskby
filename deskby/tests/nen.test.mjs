import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { backendEnv, ensureBackend, inviteWindow, listenAddress, waitForBackend } = createRequire(import.meta.url)("../../deskby-desktop/nen.cjs");
const homeWith = (listen) => {
  const home = mkdtempSync(join(tmpdir(), "deskby-nen-"));
  if (listen !== undefined) writeFileSync(join(home, "config.json"), JSON.stringify({ daemon: { listen } }));
  return home;
};

test("đọc đúng chỗ phần nền nghe", () => {
  assert.deepEqual(listenAddress(homeWith()), { host: "127.0.0.1", port: 6767 });
  assert.deepEqual(listenAddress(homeWith("127.0.0.1:6800")), { host: "127.0.0.1", port: 6800 });
  assert.deepEqual(listenAddress(homeWith("0.0.0.0:6801")), { host: "127.0.0.1", port: 6801 });
  assert.deepEqual(listenAddress(homeWith("[::1]:6802")), { host: "::1", port: 6802 });
  assert.equal(listenAddress(homeWith("\\\\.\\pipe\\deskby")), null);
});

test("biến của agent hay của Paseo không lọt vào phần nền", () => {
  const env = backendEnv({ Path: "x", PASEO_AGENT_ID: "a", PASEO_HOME: "b", ELECTRON_NO_ASAR: "1" }, "C:/paseo.cmd");
  assert.deepEqual(env, { Path: "x", ELECTRON_RUN_AS_NODE: "1", PASEO_NODE_ENV: "production", PASEO_CLI: "C:/paseo.cmd" });
});

test("đã có phần nền chạy thì không bật thêm, thiếu bộ nền thì báo thiếu", async (t) => {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const options = { root: join(tmpdir(), "khong-co-bo-nen"), execPath: join(tmpdir(), "khong-co.exe") };
  assert.equal(await ensureBackend({ ...options, home: homeWith(`127.0.0.1:${port}`) }), "running");
  assert.equal(await ensureBackend({ ...options, home: homeWith("127.0.0.1:1") }), "missing");
});

test("chờ phần nền rồi trả địa chỉ, quá giờ thì báo lỗi", async (t) => {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const { port } = server.address();
  assert.equal(await waitForBackend(homeWith(`0.0.0.0:${port}`)), `127.0.0.1:${port}`);
  assert.equal(await waitForBackend(homeWith("\\\\.\\pipe\\deskby")), null);
  await assert.rejects(waitForBackend(homeWith("127.0.0.1:1"), 100));
});

test("mã mời lấy từ phần nền, lỗi thì không lộ nội dung trả về", async () => {
  const root = mkdtempSync(join(tmpdir(), "deskby-moi-"));
  const bin = join(root, "node_modules", "@getpaseo", "cli", "bin");
  mkdirSync(bin, { recursive: true });
  const place = { root, execPath: process.execPath, home: homeWith() };
  const answer = (code) => writeFileSync(join(bin, "paseo"), code);
  answer(`console.log(JSON.stringify({ token: process.argv.slice(2).join(" ") }))`);
  assert.equal(await inviteWindow(place), `access invite --add-device owner --expires 2m --json --home ${place.home}`);
  answer(`console.log("bi-mat"); process.exit(1)`);
  await assert.rejects(inviteWindow(place), (error) => !error.message.includes("bi-mat"));
});
