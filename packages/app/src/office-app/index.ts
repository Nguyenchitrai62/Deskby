import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import { router, type Href } from "expo-router";
import { useAddProjectFlowStore } from "@/stores/add-project-flow-store";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { build } from "./build.json";
import type { LookDoor } from "./scenes/look-sync";
import { useOfficeHomeStore, type OfficeHome } from "./home-store";

interface UpdateModule {
  prepare(build: number): Promise<number>;
  append(base64: string): Promise<number>;
  discard(): Promise<void>;
  metered(): Promise<boolean>;
  progress(percent: number): Promise<void>;
  finish(ready: boolean): Promise<void>;
  pause(ms: number): Promise<void>;
  install(): Promise<void>;
}

/** Cửa sổ Office trên máy tính mở sẵn cửa này, xem office-desktop/preload.cjs. */
interface DesktopShell {
  /** Bản đã cài, có thể cũ hơn giao diện đang chạy. */
  build: number;
  /** Phần nền trên chính máy này; bản app cũ hơn 0.0.2 chưa có. */
  backend?: {
    /** Chờ phần nền sẵn sàng rồi trả địa chỉ, `null` là máy này không có. */
    address(): Promise<string | null>;
    /** Mã mời dùng một lần, mỗi lần mở app chỉ xin được một lần. */
    invite(): Promise<string>;
  };
  update: Omit<UpdateModule, "metered"> & { verify(sha256: string): Promise<boolean> };
}

/** Cửa cho plugin Office biết đang chạy trong app riêng nào, và cài bản mới khi có. */
export interface OfficeApp {
  build: number;
  platform: string;
  update: UpdateModule | DesktopShell["update"] | null;
  /** Có khi chạy trong app máy tính. */
  desktop?: { build: number };
  /** Plugin báo số việc mới, tên và chat gần đây cho màn chính. */
  publish(home: OfficeHome): void;
  /** Mở màn chính với sẵn một dự án để viết chat mới. */
  newChat(input: { serverId: string; projectId: string; directory: string; name: string }): void;
  addProject(): void;
  hasScene(): boolean;
  /** Giao diện dùng chung giữa các máy; có sau khi app đọc xong cài đặt. */
  look?: LookDoor;
}

declare global {
  // Plugin chạy cùng môi trường JS với app nên đọc được biến này; app Paseo gốc thì không có.
  var __OFFICE_APP__: OfficeApp | undefined;
  var __OFFICE_DESKTOP__: DesktopShell | undefined;
}

let sceneShown = false;
export function setSceneShown(shown: boolean): void {
  sceneShown = shown;
}

/** Gọi một lần lúc mở app, trước khi plugin nào được nạp. */
export function registerOfficeApp(): void {
  const desktop = globalThis.__OFFICE_DESKTOP__;
  globalThis.__OFFICE_APP__ = {
    build,
    platform: Platform.OS,
    update: desktop?.update ?? requireOptionalNativeModule<UpdateModule>("OfficeUpdate"),
    desktop: desktop && { build: desktop.build },
    publish: (home) => useOfficeHomeStore.getState().publish(home),
    newChat: ({ serverId, projectId, directory, name }) =>
      router.dismissTo(
        buildNewWorkspaceRoute({
          serverId,
          projectId,
          sourceDirectory: directory,
          displayName: name,
        }) as Href,
      ),
    hasScene: () => sceneShown,
    addProject: () => useAddProjectFlowStore.getState().open(),
  };
}

/** Test của Paseo không gọi `registerOfficeApp`, nên vẫn thấy giao diện gốc. */
export function isOfficeApp(): boolean {
  return globalThis.__OFFICE_APP__ !== undefined;
}
