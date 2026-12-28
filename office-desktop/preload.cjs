// Cửa duy nhất giao diện Office gọi được xuống máy: nối vào phần nền trên máy này, tải và cài bản mới. Phần cập nhật cùng tên hàm với phần cập nhật trên điện thoại.
const { contextBridge, ipcRenderer } = require("electron");

/** Electron gắn thêm lời dẫn vào câu lỗi; người dùng chỉ cần câu gốc. */
const LEAD = /^Error invoking remote method '[^']*': (Error: )?/;
const call =
  (name, channel = "ban-moi") =>
  (...args) =>
    ipcRenderer.invoke(channel, name, ...args).catch((error) => {
      throw new Error(error.message.replace(LEAD, ""));
    });
const build = Number(process.argv.find((arg) => arg.startsWith("--office-ban="))?.split("=")[1]);

if (build > 0) {
  contextBridge.exposeInMainWorld("__OFFICE_DESKTOP__", {
    build,
    backend: { address: call("address", "may-nay"), invite: call("invite", "may-nay") },
    update: {
      prepare: call("prepare"),
      append: call("append"),
      discard: call("discard"),
      verify: call("verify"),
      progress: call("progress"),
      finish: call("finish"),
      pause: call("pause"),
      install: call("install"),
    },
  });
}
