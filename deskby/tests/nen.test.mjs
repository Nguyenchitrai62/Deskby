import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  backendEnv,
  ensureBackend,
  executableOf,
  inviteWindow,
  listenAddress,
  samePath,
  stopBackend,
  waitForBackend,
} = createRequire(import.meta.url)("../../deskby-desktop/nen.cjs");
const homeWith = (listen) => {
  const home = mkdtempSync(join(tmpdir(), "deskby-nen-"));
  if (listen !== undefined) writeFileSync(join(home, "config.json"), JSON.stringify({ daemon: { listen } }));
  return home;
};

/** Dựng một tiến trình con giả làm phần nền đang nghe trên cổng riêng (không đụng 6767 hay ~/.paseo). */
async function spawnFakeDaemon(t) {
  const home = mkdtempSync(join(tmpdir(), "deskby-stop-home-"));
  const root = mkdtempSync(join(tmpdir(), "deskby-stop-root-"));
  const bin = join(root, "node_modules", "@getpaseo", "cli", "bin");
  mkdirSync(bin, { recursive: true });
  const child = spawn(
    process.execPath,
    [
      "-e",
      `const net = require("node:net");
       const s = net.createServer().listen(0, "127.0.0.1", () => {
         console.log(String(s.address().port));
       });
       setInterval(() => {}, 60_000);`,
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  t.after(() => {
    try {
      child.kill("SIGKILL");
    } catch {
      /* đã thoát */
    }
    rmSync(home, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  });
  const port = await new Promise((resolve, reject) => {
    let buf = "";
    child.stdout.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const line = buf.split(/\r?\n/).find(Boolean);
      if (line) resolve(Number(line));
    });
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`fake daemon exited early (${code})`)));
  });
  writeFileSync(join(home, "config.json"), JSON.stringify({ daemon: { listen: `127.0.0.1:${port}` } }));
  writeFileSync(join(home, "paseo.pid"), JSON.stringify({ pid: child.pid, startedAt: new Date().toISOString() }));
  return { home, root, bin, child, port };
}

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

test("stopBackend: dừng sạch phần nền đi kèm qua lệnh daemon stop", async (t) => {
  const { home, root, bin, child, port } = await spawnFakeDaemon(t);
  const argsFile = join(home, "stop-args.json");
  writeFileSync(
    join(bin, "paseo"),
    `const fs = require("node:fs");
     const path = require("node:path");
     fs.writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));
     const info = JSON.parse(fs.readFileSync(path.join(${JSON.stringify(home)}, "paseo.pid"), "utf8"));
     process.kill(info.pid, "SIGKILL");`,
  );
  const result = await stopBackend(
    { root, execPath: process.execPath, home },
    { timeoutMs: 5_000, killTimeoutMs: 2_000, processPath: async () => process.execPath },
  );
  assert.equal(result, "stopped");
  assert.deepEqual(JSON.parse(readFileSync(argsFile, "utf8")), [
    "daemon",
    "stop",
    "--home",
    home,
    "--timeout",
    "5",
    "--force",
    "--kill-timeout",
    "2",
  ]);
  await assert.rejects(waitForBackend(home, 150));
  assert.throws(() => process.kill(child.pid, 0));
  assert.ok(port > 0);
});

test("stopBackend: daemon stop treo/lỗi thì fallback dừng cây tiến trình an toàn", async (t) => {
  const { home, root, bin, child } = await spawnFakeDaemon(t);
  writeFileSync(join(bin, "paseo"), `process.exit(1);`);
  let killedPid = null;
  const result = await stopBackend(
    { root, execPath: process.execPath, home },
    {
      timeoutMs: 2_000,
      killTimeoutMs: 3_000,
      waitMs: 300,
      processPath: async () => process.execPath,
      killProcessTree: async (pid) => {
        killedPid = pid;
        process.kill(pid, "SIGKILL");
      },
    },
  );
  assert.equal(result, "forced");
  assert.equal(killedPid, child.pid);
  await assert.rejects(waitForBackend(home, 150));
});

test("stopBackend: không đụng Paseo bên ngoài, PID đã tắt, thiếu bộ nền, hoặc không xác minh được đường dẫn", async (t) => {
  const { home, root, bin, child } = await spawnFakeDaemon(t);
  const touched = join(home, "cli-called");
  writeFileSync(join(bin, "paseo"), `require("node:fs").writeFileSync(${JSON.stringify(touched)}, "1");`);

  // Paseo chạy từ file thực thi khác -> không được gọi CLI, tiến trình vẫn sống.
  const external = await stopBackend(
    { root, execPath: process.execPath, home },
    { processPath: async () => join(tmpdir(), "external-paseo", "node.exe") },
  );
  assert.equal(external, "external");
  assert.doesNotThrow(() => process.kill(child.pid, 0));
  assert.throws(() => readFileSync(touched));

  // Không đọc được đường dẫn file thực thi của PID đang sống -> không liều giết.
  const unknown = await stopBackend(
    { root, execPath: process.execPath, home },
    { processPath: async () => null },
  );
  assert.equal(unknown, "unknown");
  assert.doesNotThrow(() => process.kill(child.pid, 0));

  // Kiểm tra tra cứu đường dẫn thật bằng executableOf + samePath trên tiến trình con tạm.
  const actualExe = await executableOf(child.pid);
  assert.ok(actualExe, "phải đọc được đường dẫn tiến trình con");
  assert.equal(samePath(actualExe, process.execPath), true);
  if (process.platform === "win32") {
    assert.equal(samePath(actualExe.toUpperCase(), process.execPath.toLowerCase()), true);
  }

  // Thiếu bộ nền đi kèm -> missing; không có paseo.pid -> not-running.
  assert.equal(
    await stopBackend({ root: join(tmpdir(), "khong-co-nen"), execPath: process.execPath, home }),
    "missing",
  );
  assert.equal(
    await stopBackend({ root, execPath: process.execPath, home: homeWith("127.0.0.1:1") }),
    "not-running",
  );
});
