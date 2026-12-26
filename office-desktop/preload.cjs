// Cửa duy nhất giao diện Office gọi được xuống máy: tải và cài bản mới. Cùng tên hàm với phần cập nhật trên điện thoại.
const { contextBridge, ipcRenderer } = require("electron");

/** Electron gắn thêm lời dẫn vào câu lỗi; người dùng chỉ cần câu gốc. */
const LEAD = /^Error invoking remote method '[^']*': (Error: )?/;
const call =
  (name) =>
  (...args) =>
    ipcRenderer.invoke("ban-moi", name, ...args).catch((error) => {
      throw new Error(error.message.replace(LEAD, ""));
    });
const build = Number(process.argv.find((arg) => arg.startsWith("--office-ban="))?.split("=")[1]);

if (build > 0) {
  contextBridge.exposeInMainWorld("__OFFICE_DESKTOP__", {
    build,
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
