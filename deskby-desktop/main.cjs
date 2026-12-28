// Deskby trên máy tính: một cửa sổ cho giao diện, và phần nền đi kèm (nen.cjs). Máy đang chạy Paseo thì nối vào đó, không dừng hay cập nhật nó.
const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  dialog,
  ipcMain,
  nativeImage,
  net,
  protocol,
  session,
  shell,
} = require("electron");
const { spawn } = require("node:child_process");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { NewVersion } = require("./ban-moi.cjs");
const { buildOf, chooseWeb } = require("./giao-dien.cjs");
const { ensureBackend, inviteWindow, stopBackend, waitForBackend } = require("./nen.cjs");

const ORIGIN = "paseo://app"; // Paseo chỉ nhận cửa sổ mang đúng nguồn này.
const ICON = path.join(__dirname, "icon.png");
app.setName("Deskby");
const APP_ID = "vn.trainc.deskby"; // Cũng là tên mục khởi động trong registry; installer.nsh xoá theo tên này.
app.setAppUserModelId(APP_ID);
if (process.env.DESKBY_DESKTOP_DATA) app.setPath("userData", process.env.DESKBY_DESKTOP_DATA);
protocol.registerSchemesAsPrivileged([
  {
    scheme: "paseo",
    privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
  },
]);

/** Chữ ở khay, menu và thông báo theo ngôn ngữ của máy, như thông báo trên điện thoại. */
function say(vi, en) {
  return /^vi/i.test(app.getPreferredSystemLanguages()[0] ?? "") ? vi : en;
}

const BUNDLED = path.join(process.resourcesPath ?? __dirname, "web");
/** Bản đã cài là bản đóng trong file cài, không phải giao diện mới máy dựng app để ở ~/.deskby-app. */
const installed = () =>
  Number(process.env.DESKBY_DESKTOP_BUILD) || (app.isPackaged ? buildOf(BUNDLED) : 0);

let window = null;
let tray = null;
let quitting = false;
const stateFile = () => path.join(app.getPath("userData"), "cua-so.json");

/** Mục khởi động luôn còn trong Task Manager; tắt chỉ là chuyển sang Disabled, bật lại được ở cả hai nơi. */
const setStartup = (enabled) =>
  app.setLoginItemSettings({ openAtLogin: true, enabled, args: ["--an"] });
const startsWithWindows = () => app.getLoginItemSettings().executableWillLaunchAtLogin;

/** Chưa có mục nào thì mới đăng ký. Mục đã tắt trong Task Manager vẫn còn đó, nên không bị bật lại. */
function registerStartup() {
  // Bản chạy thử có thư mục dữ liệu riêng, không được giành mục này của bản đã cài.
  if (!app.isPackaged || process.env.DESKBY_DESKTOP_DATA || process.platform !== "win32") return;
  if (!app.getLoginItemSettings().launchItems.some((item) => item.name === APP_ID))
    setStartup(true);
}

function show() {
  if (!window) return createWindow();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function openOutside(url) {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
}

/** Tải xong mới hỏi, và chỉ hỏi một lần cho mỗi bản; muốn cài sau thì có nút trong mục "Có gì mới". */
function offerInstall(install) {
  const notice = new Notification({
    title: say("Đã tải xong bản Deskby mới", "Deskby update downloaded"),
    body: say("Bấm để cài", "Click to install"),
    icon: ICON,
  });
  notice.on("click", async () => {
    show();
    const { response } = await dialog.showMessageBox(window, {
      type: "question",
      title: "Deskby",
      message: say("Cài bản mới và mở lại Deskby?", "Install the update and reopen Deskby?"),
      detail: say(
        "Mất khoảng một phút. Agent đang chạy sẽ dừng, mở lại chat rồi nhắn là làm tiếp.",
        "Takes about a minute. Running agents stop; open the chat and send a message to continue.",
      ),
      buttons: [say("Cài ngay", "Install now"), say("Để sau", "Later")],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) install().catch((error) => dialog.showErrorBox("Deskby", error.message));
  });
  notice.show();
}

function setUpUpdates(backend) {
  const fresh = new NewVersion(path.join(app.getPath("userData"), "ban-moi"));
  fresh.clean(installed());
  let installing = false;
  const install = async () => {
    if (installing) return;
    installing = true;
    let stopped = false;
    try {
      const file = await fresh.ready();
      if (!file) {
        fresh.discard();
        throw new Error(
          say("File cài bị lệch, thử lại nhé", "The install file doesn't match, please try again"),
        );
      }
      // Dừng phần nền đi kèm trước khi chạy bộ cài im lặng, tránh supervisor bật lại worker làm khoá thư mục cài.
      const stopResult = await backend.stop();
      stopped = stopResult === "stopped" || stopResult === "forced";
      const setup = spawn(file, ["--updated", "/S", "--force-run"], {
        cwd: path.dirname(file),
        detached: true,
        stdio: "ignore",
      });
      await new Promise((resolve, reject) => {
        setup.once("spawn", resolve);
        setup.once("error", reject);
      });
      setup.unref();
      app.quit();
    } catch (error) {
      installing = false;
      if (stopped) void backend.restart();
      if (error instanceof Error && "code" in error && error.code) {
        throw new Error(
          say(
            `Không mở được bộ cài (${error.code}), thử lại nhé`,
            `Could not launch the installer (${error.code}), please try again`,
          ),
          { cause: error },
        );
      }
      throw error;
    }
  };
  const actions = {
    prepare: (build) => fresh.prepare(build),
    append: (base64) => fresh.append(base64),
    discard: () => fresh.discard(),
    verify: (sha256) => fresh.verify(sha256),
    progress: (percent) => window?.setProgressBar(percent / 100),
    finish: (ready) => {
      window?.setProgressBar(-1);
      if (ready) offerInstall(install);
    },
    pause: (ms) => new Promise((done) => setTimeout(done, Math.min(Number(ms) || 0, 60_000))),
    install,
  };
  handle("ban-moi", actions);
}

/** Chỉ khung chính của giao diện Deskby được gọi, trang nhúng bên trong thì không. */
function handle(channel, actions) {
  ipcMain.handle(channel, (event, name, ...args) => {
    const frame = event.senderFrame;
    const ours = frame && frame === event.sender.mainFrame && frame.url.startsWith(`${ORIGIN}/`);
    if (!ours || !Object.hasOwn(actions, name)) throw new Error("Không được phép");
    return actions[name](...args);
  });
}

/** Bật phần nền đi kèm, và cho giao diện biết địa chỉ để tự nối vào. */
function setUpBackend() {
  const bundled = app.isPackaged && !process.env.DESKBY_DESKTOP_NO_BACKEND;
  const place = {
    root: path.join(process.resourcesPath, "nen"),
    execPath: process.execPath,
    home: path.join(homedir(), ".paseo"),
  };
  const started = bundled
    ? ensureBackend(place).catch((error) => {
        dialog.showErrorBox("Deskby", error.message);
        return "missing";
      })
    : Promise.resolve("missing");
  // Giao diện chỉ cần mã mời lúc vừa mở; sau đó thì khoá lại, để plugin chạy trong trang không xin được.
  let invited = false;
  handle("may-nay", {
    address: async () => ((await started) === "missing" ? null : waitForBackend(place.home)),
    invite: () => {
      if (!bundled || invited) throw new Error("Không được phép");
      invited = true;
      return inviteWindow(place);
    },
  });
  return {
    /** Dừng phần nền đi kèm trước khi cài bản mới; máy chạy Paseo bên ngoài thì bỏ qua. */
    stop: async () => {
      const state = await started;
      if (!bundled || state === "missing") return "missing";
      return stopBackend(place);
    },
    /** Bật lại phần nền nếu không mở được bộ cài sau khi đã dừng. */
    restart: () =>
      bundled ? ensureBackend(place).catch(() => "missing") : Promise.resolve("missing"),
  };
}

function createWindow() {
  let saved = {};
  try {
    saved = JSON.parse(readFileSync(stateFile(), "utf8"));
  } catch {
    /* lần đầu */
  }
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 520,
    ...saved.bounds,
    title: "Deskby",
    icon: ICON,
    backgroundColor: "#171918",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      preload: path.join(__dirname, "preload.cjs"),
      additionalArguments: [`--deskby-ban=${installed()}`],
    },
  });
  if (saved.maximized) window.maximize();
  window.once("ready-to-show", () => {
    if (!process.argv.includes("--an")) window.show();
  });
  // Trang chỉ được ở trong giao diện Deskby; link khác mở bằng trình duyệt.
  window.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) {
      event.preventDefault();
      openOutside(url);
    }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: "deny" };
  });
  window.on("close", (event) => {
    try {
      writeFileSync(
        stateFile(),
        JSON.stringify({ bounds: window.getNormalBounds(), maximized: window.isMaximized() }),
      );
    } catch {
      /* không nhớ được cỡ cửa sổ thì thôi */
    }
    // Đóng cửa sổ thì thu xuống khay để vẫn nhận thông báo.
    if (!quitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on("closed", () => {
    window = null;
  });
  void window.loadURL(`${ORIGIN}/`);
}

async function start() {
  await app.whenReady();
  mkdirSync(app.getPath("userData"), { recursive: true });
  const root =
    process.env.DESKBY_DESKTOP_WEB || chooseWeb(path.join(homedir(), ".deskby-app"), BUNDLED);
  protocol.handle("paseo", (request) => {
    const { hostname, pathname } = new URL(request.url);
    const file = path.join(root, decodeURIComponent(pathname));
    const inside = path.relative(root, file);
    if (hostname !== "app" || inside.startsWith("..") || path.isAbsolute(inside))
      return new Response("Not found", { status: 404 });
    return net.fetch(
      pathToFileURL(
        inside && path.extname(inside) ? file : path.join(root, "index.html"),
      ).toString(),
    );
  });
  const allowed = new Set([
    "notifications",
    "clipboard-sanitized-write",
    "clipboard-read",
    "media",
    "fullscreen",
  ]);
  session.defaultSession.setPermissionRequestHandler((contents, permission, done) =>
    done(contents.getURL().startsWith(`${ORIGIN}/`) && allowed.has(permission)),
  );
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "Deskby",
        submenu: [
          { label: say("Tải lại", "Reload"), role: "reload" },
          { label: say("Công cụ nhà phát triển", "Developer tools"), role: "toggleDevTools" },
          { type: "separator" },
          { label: say("Thoát hẳn", "Quit"), accelerator: "Ctrl+Q", click: () => app.quit() },
        ],
      },
      {
        label: say("Sửa", "Edit"),
        submenu: [
          { role: "undo", label: say("Hoàn tác", "Undo") },
          { role: "redo", label: say("Làm lại", "Redo") },
          { type: "separator" },
          { role: "cut", label: say("Cắt", "Cut") },
          { role: "copy", label: say("Chép", "Copy") },
          { role: "paste", label: say("Dán", "Paste") },
          { role: "selectAll", label: say("Chọn hết", "Select all") },
        ],
      },
      {
        label: say("Xem", "View"),
        submenu: [
          { role: "zoomIn", label: say("Phóng to", "Zoom in") },
          { role: "zoomOut", label: say("Thu nhỏ", "Zoom out") },
          { role: "resetZoom", label: say("Cỡ gốc", "Actual size") },
          { role: "togglefullscreen", label: say("Toàn màn hình", "Full screen") },
        ],
      },
    ]),
  );
  const backend = setUpBackend();
  setUpUpdates(backend);
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip("Deskby");
  tray.on("click", show);
  const menu = () =>
    Menu.buildFromTemplate([
      { label: say("Mở Deskby", "Open Deskby"), click: show },
      {
        label: say("Mở cùng Windows", "Start with Windows"),
        type: "checkbox",
        checked: startsWithWindows(),
        enabled: app.isPackaged,
        click: (item) => setStartup(item.checked),
      },
      { type: "separator" },
      { label: say("Thoát hẳn", "Quit"), click: () => app.quit() },
    ]);
  // Dựng menu lúc bấm, để dấu tích đúng cả khi vừa đổi trong Task Manager.
  tray.on("right-click", () => tray.popUpContextMenu(menu()));
  registerStartup();
  createWindow();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", show);
  app.on("before-quit", () => {
    quitting = true;
  });
  app.on("window-all-closed", () => {});
  void start();
}
