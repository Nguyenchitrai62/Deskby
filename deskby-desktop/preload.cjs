// Cửa duy nhất giao diện Deskby gọi được xuống máy: nối vào phần nền trên máy này, xem và vào bản mới.
const { contextBridge, ipcRenderer } = require("electron");

/** Electron gắn thêm lời dẫn vào câu lỗi; người dùng chỉ cần câu gốc. */
const LEAD = /^Error invoking remote method '[^']*': (Error: )?/;
const call =
  (name, channel = "ban-moi") =>
  (...args) =>
    ipcRenderer.invoke(channel, name, ...args).catch((error) => {
      throw new Error(error.message.replace(LEAD, ""));
    });
const build = Number(process.argv.find((arg) => arg.startsWith("--deskby-ban="))?.split("=")[1]);

if (build > 0) {
  contextBridge.exposeInMainWorld("__DESKBY_DESKTOP__", {
    build,
    backend: { address: call("address", "may-nay"), invite: call("invite", "may-nay") },
    update: {
      state: call("state"),
      check: call("check"),
      restart: call("restart"),
      onChange: (listener) => {
        ipcRenderer.on("ban-moi-doi", (_event, state) => listener(state));
      },
    },
  });
}
