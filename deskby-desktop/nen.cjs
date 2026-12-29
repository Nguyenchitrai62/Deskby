// Phần nền đi kèm app: agent, phòng, lịch. Chạy bằng chính Deskby.exe ở chế độ Node, tách khỏi cửa sổ,
// nên đóng cửa sổ thì điện thoại vẫn nối được. Máy đang chạy Paseo hoặc phần nền khác thì không bật thêm.
const { execFile, spawn } = require("node:child_process");
const { existsSync, readFileSync, readlinkSync, realpathSync } = require("node:fs");
const net = require("node:net");
const { homedir } = require("node:os");
const path = require("node:path");

const DEFAULT_LISTEN = "127.0.0.1:6767";

/** Chỗ phần nền sẽ nghe, theo cấu hình của máy. Trả về null khi nó không nghe bằng cổng mạng. */
function listenAddress(home) {
  let listen = DEFAULT_LISTEN;
  try {
    const config = JSON.parse(readFileSync(path.join(home, "config.json"), "utf8"));
    listen = config.daemon?.listen ?? listen;
  } catch {
    /* máy mới, chưa có cấu hình */
  }
  const match = /^(?:tcp:\/\/)?(.*?):?(\d+)$/.exec(String(listen));
  if (!match) return null;
  const host = match[1].replace(/^\[|\]$/g, "");
  const everywhere = !host || host === "0.0.0.0" || host === "::";
  return { host: everywhere ? "127.0.0.1" : host, port: Number(match[2]) };
}

function answers({ host, port }) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port, timeout: 1500 });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

/** Môi trường sạch: biến PASEO_* của nơi mở app (vd terminal của một agent) không được lọt vào. */
function backendEnv(base, shim) {
  const kept = Object.entries(base).filter(([key]) => !/^(PASEO|ELECTRON)_/i.test(key));
  return {
    ...Object.fromEntries(kept),
    ELECTRON_RUN_AS_NODE: "1",
    PASEO_NODE_ENV: "production",
    PASEO_CLI: shim,
  };
}

/** Bật phần nền nếu chưa có gì đang nghe. Trả về "running", "started" hoặc "missing". */
async function ensureBackend({
  root,
  execPath,
  home = path.join(homedir(), ".paseo"),
  env = process.env,
}) {
  const entry = path.join(root, "node_modules", "@getpaseo", "cli", "bin", "paseo");
  const address = listenAddress(home);
  if (address && (await answers(address))) return "running";
  if (!existsSync(entry)) return "missing";
  const args = ["--disable-warning=DEP0040", entry, "--home", home, "start"];
  const child = spawn(execPath, args, {
    cwd: homedir(),
    env: backendEnv(env, path.join(root, "paseo.cmd")),
    detached: true,
    windowsHide: true,
    stdio: "ignore",
  });
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  child.unref();
  return "started";
}

/** Chờ phần nền nghe được. Lần mở đầu sau khi cài, Windows quét từng file nên có thể mất hơn một phút. */
async function waitForBackend(home, timeoutMs = 180_000) {
  const address = listenAddress(home);
  if (!address) return null;
  for (const end = Date.now() + timeoutMs; Date.now() < end; ) {
    if (await answers(address)) {
      const host = address.host.includes(":") ? `[${address.host}]` : address.host;
      return `${host}:${address.port}`;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Phần nền chưa mở được");
}

/**
 * Mã mời dùng một lần cho chính cửa sổ này, xin qua kênh riêng của tài khoản Windows đang đăng nhập.
 * Nhờ vậy phần nền có đặt mật khẩu thì app cùng máy vẫn vào được, còn máy khác vẫn phải có mật khẩu.
 */
function inviteWindow({ root, execPath, home, env = process.env }) {
  const entry = path.join(root, "node_modules", "@getpaseo", "cli", "bin", "paseo");
  const invite = ["access", "invite", "--add-device", "owner", "--expires", "2m", "--json"];
  return new Promise((resolve, reject) => {
    execFile(
      execPath,
      ["--disable-warning=DEP0040", entry, ...invite, "--home", home],
      { env: backendEnv(env, path.join(root, "paseo.cmd")), windowsHide: true, timeout: 60_000 },
      (error, stdout) => {
        // Không đưa nội dung lệnh vào câu lỗi: trong đó có mã mời.
        if (error) return reject(new Error("Phần nền không cấp được mã mời"));
        try {
          resolve(JSON.parse(stdout).token);
        } catch {
          reject(new Error("Phần nền trả lời không đúng dạng"));
        }
      },
    );
  });
}

function isPidRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function readPid(home) {
  try {
    const info = JSON.parse(readFileSync(path.join(home, "paseo.pid"), "utf8"));
    return Number.isInteger(info?.pid) && info.pid > 0 ? info.pid : null;
  } catch {
    return null;
  }
}

function normalizePath(file) {
  let resolved = path.resolve(file);
  try {
    resolved = realpathSync(resolved);
  } catch {
    /* file có thể không còn hoặc chưa truy cập được */
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function samePath(a, b) {
  if (!a || !b) return false;
  return normalizePath(a) === normalizePath(b);
}

function executableOf(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return Promise.resolve(null);
  if (process.platform === "win32") {
    const powershell = path.join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    return new Promise((resolve) => {
      execFile(
        powershell,
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).Path`,
        ],
        { windowsHide: true, timeout: 10_000 },
        (error, stdout) => {
          const out = !error && stdout ? stdout.trim() : "";
          resolve(out || null);
        },
      );
    });
  }
  if (process.platform === "linux") {
    try {
      return Promise.resolve(readlinkSync(`/proc/${pid}/exe`));
    } catch {
      return Promise.resolve(null);
    }
  }
  return new Promise((resolve) => {
    execFile("ps", ["-p", String(pid), "-o", "comm="], { timeout: 5_000 }, (error, stdout) => {
      const out = !error && stdout ? stdout.trim() : "";
      resolve(out || null);
    });
  });
}

function killTree(pid) {
  if (process.platform === "win32") {
    const taskkill = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe");
    return new Promise((resolve, reject) => {
      execFile(
        taskkill,
        ["/PID", String(pid), "/T", "/F"],
        { windowsHide: true, timeout: 10_000 },
        (error) => {
          if (error) return reject(error);
          resolve();
        },
      );
    });
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if (error?.code !== "ESRCH") throw error;
  }
  return Promise.resolve();
}

async function isBackendDown(pid, address) {
  return !isPidRunning(pid) && !(address && (await answers(address)));
}

async function waitForBackendDown(pid, address, ms) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await isBackendDown(pid, address)) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return isBackendDown(pid, address);
}

function runDaemonStop({ root, execPath, home, env, entry, timeoutMs, killTimeoutMs }) {
  const stopSeconds = Math.max(1, Math.ceil(timeoutMs / 1000));
  const killSeconds = Math.max(1, Math.ceil(killTimeoutMs / 1000));
  const args = [
    "--disable-warning=DEP0040",
    entry,
    "daemon",
    "stop",
    "--home",
    home,
    "--timeout",
    String(stopSeconds),
    "--force",
    "--kill-timeout",
    String(killSeconds),
  ];
  return new Promise((resolve) => {
    execFile(
      execPath,
      args,
      {
        env: backendEnv(env, path.join(root, "paseo.cmd")),
        windowsHide: true,
        timeout: timeoutMs + killTimeoutMs + 5_000,
      },
      () => resolve(),
    );
  });
}

async function inspectBackendOwner({ home, execPath, processPath }) {
  const pid = readPid(home);
  if (!pid || pid === process.pid || !isPidRunning(pid)) return { status: "not-running" };
  const exe = await processPath(pid);
  if (!exe) return { status: isPidRunning(pid) ? "unknown" : "not-running" };
  if (!samePath(exe, execPath)) return { status: "external" };
  return { status: "owned", pid };
}

/** Dừng phần nền đi kèm trước khi cài đè. Không đụng phần nền của Paseo bên ngoài. */
async function stopBackend(
  { root, execPath, home = path.join(homedir(), ".paseo"), env = process.env },
  options = {},
) {
  const {
    timeoutMs = 15_000,
    killTimeoutMs = 3_000,
    waitMs = 2_000,
    processPath = executableOf,
    killProcessTree = killTree,
  } = options;
  const entry = path.join(root, "node_modules", "@getpaseo", "cli", "bin", "paseo");
  if (!existsSync(entry)) return "missing";

  const owner = await inspectBackendOwner({ home, execPath, processPath });
  if (owner.status !== "owned") return owner.status;
  const { pid } = owner;

  await runDaemonStop({ root, execPath, home, env, entry, timeoutMs, killTimeoutMs });

  const address = listenAddress(home);
  if (await waitForBackendDown(pid, address, waitMs)) return "stopped";

  // Fallback an toàn: chỉ dừng cây tiến trình nếu PID vẫn đúng là Deskby.exe này.
  if (isPidRunning(pid) && samePath(await processPath(pid), execPath)) {
    await killProcessTree(pid).catch(() => {});
    if (await waitForBackendDown(pid, address, killTimeoutMs)) return "forced";
  }

  return (await isBackendDown(pid, address)) ? "forced" : "timeout";
}

module.exports = {
  answers,
  backendEnv,
  ensureBackend,
  executableOf,
  inviteWindow,
  listenAddress,
  samePath,
  stopBackend,
  waitForBackend,
};
