// Tráo bản mới vào chỗ bản cũ. Chạy bằng chính Deskby.exe ở chế độ Node, từ một thư mục riêng cạnh thư mục cài:
// thư mục cài chỉ đổi tên được khi không còn tiến trình nào chạy từ đó. File này được chép ra ngoài nên không gọi file khác.
const { execFile, spawn } = require("node:child_process");
const path = require("node:path");

function plainFs() {
  try {
    return require("original-fs");
  } catch {
    return require("node:fs");
  }
}
const fs = plainFs();
/** Tham số mở lại bản cũ khi tráo không được. */
const SWAP_FAILED = "--cap-nhat-hong";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const POWERSHELL = path.join(
  process.env.SystemRoot || "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);
/** Dừng mọi tiến trình chạy từ thư mục cài, in ra số tiến trình vừa thấy. */
const STOP = `$p=$env:DESKBY_INSTDIR.TrimEnd('\\')+'\\'
$r=@(Get-Process -EA 0|?{$_.Path -and $_.Path.StartsWith($p,'OrdinalIgnoreCase')})
$r|Stop-Process -Force -EA 0
$r.Count`;

function stopAll(installDir) {
  return new Promise((resolve) => {
    execFile(
      POWERSHELL,
      ["-NoProfile", "-NonInteractive", "-Command", STOP],
      { windowsHide: true, timeout: 20_000, env: { ...process.env, DESKBY_INSTDIR: installDir } },
      (error, stdout) => resolve(error ? -1 : Number(stdout.trim())),
    );
  });
}

/** Windows còn giữ thư mục một lúc sau khi tiến trình tắt, nên thử lại vài lần. */
async function move(from, to, tries) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (attempt >= tries) throw error;
      await wait(250);
    }
  }
}

/**
 * Đổi tên hai thư mục. Không xoá gì, và hỏng ở bước nào thì bản cũ về lại đúng chỗ.
 * @param {{ installDir: string, next: string, old: string }} places
 */
async function swap({ installDir, next, old }, { stop = stopAll, tries = 40 } = {}) {
  if (!fs.existsSync(path.join(next, "Deskby.exe"))) throw new Error("Bản mới chưa đủ file");
  // Bản cũ của lần trước chưa dọn được thì để sang một bên.
  if (fs.existsSync(old)) fs.renameSync(old, `${old}-${Date.now()}`);
  for (let i = 0; i < 5 && (await stop(installDir)) !== 0; i += 1) await wait(200);
  await move(installDir, old, tries);
  try {
    await move(next, installDir, tries);
  } catch (error) {
    await move(old, installDir, tries);
    throw error;
  }
}

/** Chờ app tự đóng cho gọn, để kịp ghi dữ liệu, trước khi dừng những gì còn lại. */
async function closed(pid) {
  for (const end = Date.now() + 8000; Date.now() < end; await wait(100)) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
  }
}

function open(installDir, args) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key !== "ELECTRON_RUN_AS_NODE"),
  );
  spawn(path.join(installDir, "Deskby.exe"), args, {
    cwd: installDir,
    env,
    detached: true,
    stdio: "ignore",
  }).unref();
}

/** Chuẩn bị thư mục chạy riêng rồi bật việc tráo; bên gọi thoát app ngay sau đó. */
async function startSwap(places, args) {
  const { installDir, helper } = places;
  fs.rmSync(helper, { recursive: true, force: true });
  fs.mkdirSync(helper, { recursive: true });
  // Chế độ Node chỉ cần Deskby.exe và các file nằm ngay cạnh nó.
  for (const entry of fs.readdirSync(installDir, { withFileTypes: true })) {
    if (!entry.isFile() || /^Uninstall /i.test(entry.name)) continue;
    const from = path.join(installDir, entry.name);
    try {
      fs.linkSync(from, path.join(helper, entry.name));
    } catch {
      fs.copyFileSync(from, path.join(helper, entry.name));
    }
  }
  const script = path.join(helper, "trao.cjs");
  fs.writeFileSync(script, require("node:fs").readFileSync(__filename));
  const child = spawn(
    path.join(helper, "Deskby.exe"),
    [script, JSON.stringify(places), JSON.stringify(args)],
    {
      cwd: path.dirname(installDir),
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      detached: true,
      windowsHide: true,
      stdio: "ignore",
    },
  );
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  child.unref();
}

if (process.env.ELECTRON_RUN_AS_NODE && process.argv[1] === __filename) {
  const places = JSON.parse(process.argv[2]);
  const args = JSON.parse(process.argv[3]);
  closed(process.ppid)
    .then(() => swap(places))
    .then(
      () => open(places.installDir, args),
      () => open(places.installDir, [...args, SWAP_FAILED]),
    );
}

module.exports = { SWAP_FAILED, startSwap, swap };
