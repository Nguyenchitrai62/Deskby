import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import { router, type Href } from "expo-router";
import { useAddProjectFlowStore } from "@/stores/add-project-flow-store";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { applyDeskbyName } from "@/i18n/i18next";
import { build } from "./build.json";
import type { LookDoor } from "./scenes/look-sync";
import { useDeskbyHomeStore, type DeskbyHome } from "./home-store";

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

/** Cửa sổ Deskby trên máy tính mở sẵn cửa này, xem deskby-desktop/preload.cjs. */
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
  /** App từ 0.0.5 tự tải và dựng bản mới; app cũ hơn thì giao diện đưa file cài xuống từng mẩu. */
  update: DesktopUpdateDoor | OldDesktopUpdate;
}

type OldDesktopUpdate = Omit<UpdateModule, "metered"> & {
  verify(sha256: string): Promise<boolean>;
};

/** Trạng thái và ý nghĩa từng bước nằm ở deskby-desktop/ban-moi.cjs. */
interface DesktopUpdateDoor {
  state(): Promise<unknown>;
  check(): Promise<void>;
  restart(): Promise<void>;
  onChange(listener: (state: unknown) => void): void;
}

/** Cửa cho plugin Deskby biết đang chạy trong app riêng nào, và cài bản mới khi có. */
export interface DeskbyApp {
  build: number;
  platform: string;
  update: UpdateModule | OldDesktopUpdate | null;
  /** Có khi chạy trong app máy tính. */
  desktop?: { build: number; update?: DesktopUpdateDoor };
  /** Plugin báo số việc mới, tên và chat gần đây cho màn chính. */
  publish(home: DeskbyHome): void;
  /** Mở màn chính với sẵn một dự án để viết chat mới. */
  newChat(input: { serverId: string; projectId: string; directory: string; name: string }): void;
  addProject(): void;
  hasScene(): boolean;
  /** Giao diện dùng chung giữa các máy; có sau khi app đọc xong cài đặt. */
  look?: LookDoor;
}

declare global {
  // Plugin chạy cùng môi trường JS với app nên đọc được biến này; app Paseo gốc thì không có.
  var __DESKBY_APP__: DeskbyApp | undefined;
  var __DESKBY_DESKTOP__: DesktopShell | undefined;
}

let sceneShown = false;
export function setSceneShown(shown: boolean): void {
  sceneShown = shown;
}

/** Gọi một lần lúc mở app, trước khi plugin nào được nạp. */
export function registerDeskbyApp(): void {
  const desktop = globalThis.__DESKBY_DESKTOP__;
  const door = desktop && "restart" in desktop.update ? desktop.update : undefined;
  const old = desktop && "prepare" in desktop.update ? desktop.update : null;
  globalThis.__DESKBY_APP__ = {
    build,
    platform: Platform.OS,
    update: desktop ? old : requireOptionalNativeModule<UpdateModule>("DeskbyUpdate"),
    desktop: desktop && { build: desktop.build, update: door },
    publish: (home) => useDeskbyHomeStore.getState().publish(home),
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
  applyDeskbyName();
}

/** Test của Paseo không gọi `registerDeskbyApp`, nên vẫn thấy giao diện gốc. */
export function isDeskbyApp(): boolean {
  return globalThis.__DESKBY_APP__ !== undefined;
}
