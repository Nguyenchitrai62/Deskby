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
const { execFile } = require("node:child_process");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { promisify } = require("node:util");
const { Updates } = require("./ban-moi.cjs");
const { packed } = require("./bung.cjs");
const { buildOf, chooseWeb } = require("./giao-dien.cjs");
const {
  answers,
  ensureBackend,
  inviteWindow,
  listenAddress,
  stopBackend,
  waitForBackend,
} = require("./nen.cjs");
const { SWAP_FAILED, startSwap } = require("./trao.cjs");

const ORIGIN = "paseo://app"; // Paseo chỉ nhận cửa sổ mang đúng nguồn này.
const CHECK_MS = 30 * 60_000;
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

/** Báo một lần cho mỗi bản; muốn để sau thì có nút trong mục "Thông báo", và lần mở máy sau tự vào bản mới. */
function announce(restart) {
  const notice = new Notification({
    title: say("Bản Deskby mới đã sẵn sàng", "A new Deskby version is ready"),
    body: say("Bấm để khởi động lại, mất vài giây", "Click to restart, it takes a few seconds"),
    icon: ICON,
  });
  notice.on("click", async () => {
    show();
    const { response } = await dialog.showMessageBox(window, {
      type: "question",
      title: "Deskby",
      message: say(
        "Khởi động lại Deskby để dùng bản mới?",
        "Restart Deskby to use the new version?",
      ),
      detail: say(
        "Mất vài giây. Agent đang chạy sẽ dừng, mở lại chat rồi nhắn là làm tiếp.",
        "Takes a few seconds. Running agents stop; open the chat and send a message to continue.",
      ),
      buttons: [say("Khởi động lại", "Restart"), say("Để sau", "Later")],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) restart().catch((error) => dialog.showErrorBox("Deskby", error.message));
  });
  notice.show();
}

function setUpUpdates(updates, backend) {
  let announced = 0;
  const restart = async () => {
    const before = updates.state;
    if (before.phase === "installing") return;
    if (!(await updates.ready()))
      throw new Error(say("Bản mới chưa tải xong", "The update is not ready yet"));
    updates.set({ phase: "installing", error: "" });
    let stopped = false;
    try {
      // Dừng phần nền cho gọn trước; trao.cjs dừng nốt những gì còn chạy từ thư mục cài.
      stopped = ["stopped", "forced"].includes(await backend.stop());
      await startSwap(updates.places, []);
      app.quit();
    } catch (error) {
      updates.set({ ...before, error: error.message });
      if (stopped) void backend.restart();
      throw error;
    }
  };
  updates.onChange((state) => {
    window?.webContents.send("ban-moi-doi", state);
    window?.setProgressBar(state.phase === "loading" ? state.percent / 100 : -1);
    if (state.phase !== "ready" || state.build === announced) return;
    announced = state.build;
    announce(restart);
  });
  handle("ban-moi", {
    state: () => updates.state,
    check: () => void updates.check(),
    restart,
  });
  void updates.clean().then(() => updates.check());
  setInterval(() => void updates.check(), CHECK_MS);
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

/** Chỉ bản đã cài mới tự cập nhật; bản chạy thử có thư mục dữ liệu riêng thì phải xin rõ. */
const updatesHere = () =>
  app.isPackaged &&
  process.platform === "win32" &&
  (!process.env.DESKBY_DESKTOP_DATA || process.env.DESKBY_DESKTOP_UPDATE === "1");

/**
 * Bản mới dựng xong từ lần trước mà phần nền chưa chạy, thường là lúc vừa mở máy: vào thẳng bản mới, không phải hỏi
 * vì chưa có agent nào để dừng. Vừa tráo hỏng thì thôi, để không mở đi mở lại mãi.
 */
async function enterNewVersion(updates) {
  if (process.argv.includes(SWAP_FAILED) || !(await updates.ready())) return false;
  const address = listenAddress(path.join(homedir(), ".paseo"));
  if (address && (await answers(address))) return false;
  try {
    await startSwap(updates.places, process.argv.includes("--an") ? ["--an"] : []);
    return true;
  } catch {
    return false; // còn bản đang có, dùng tiếp
  }
}

/** Bộ cài chưa bung xong phần nền, vd bị tắt giữa chừng, thì làm nốt. Tiến trình riêng để cửa sổ không khựng. */
async function unpackBackend() {
  if (!packed(process.resourcesPath)) return;
  await promisify(execFile)(
    process.execPath,
    [path.join(__dirname, "bung.cjs"), process.resourcesPath],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true },
  );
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
    ? unpackBackend()
        .then(() => ensureBackend(place))
        .catch((error) => {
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
  const updates = new Updates({
    installDir: path.dirname(process.execPath),
    installed: installed(),
    stateFile: path.join(app.getPath("userData"), "ban-moi.json"),
    home: path.join(homedir(), ".deskby-app"),
    web: (url, options) => net.fetch(url, options),
  });
  if (updatesHere() && (await enterNewVersion(updates))) return app.quit();
  const backend = setUpBackend();
  if (updatesHere()) setUpUpdates(updates, backend);
  else handle("ban-moi", { state: () => updates.state, check: () => {}, restart: () => {} });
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
  if (process.argv.includes(SWAP_FAILED)) {
    dialog.showErrorBox(
      "Deskby",
      say(
        "Chưa vào được bản mới vì có chương trình đang giữ thư mục Deskby. Bản đang dùng vẫn nguyên, bạn thử lại sau nhé.",
        "Could not switch to the new version because another program is using the Deskby folder. Your current version is intact, please try again later.",
      ),
    );
  }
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
