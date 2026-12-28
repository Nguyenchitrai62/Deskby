import {
  installSteps,
  type InstallContext,
  type InstallStep,
} from "@/components/welcome-screen/internal/model";
import { deskbyLinks } from "./version";

/** Hai cách có Deskby trên máy tính: bộ cài cho Windows, còn Mac và Linux thì chạy từ mã nguồn. */
export const DESKBY_INSTALL_METHODS = ["windows", "source"] as const;
export type DeskbyInstallMethod = (typeof DESKBY_INSTALL_METHODS)[number];

const SOURCE_COMMAND = `git clone ${deskbyLinks.repository}.git && \\
  cd Deskby && npm ci && \\
  npm run build:server`;

/** Dùng lại câu chữ của Paseo để mọi ngôn ngữ đều có sẵn, chỉ đổi thứ được tải và lệnh phải gõ. */
export function deskbyInstallSteps(
  method: DeskbyInstallMethod,
  context: InstallContext,
): InstallStep[] {
  if (method === "windows") {
    const [install, open, pair] = installSteps("desktop", context);
    const { releases } = deskbyLinks;
    const detail: InstallStep["detail"] = context.onPhone
      ? { kind: "copy", text: releases.replace("https://", ""), copies: releases }
      : { kind: "download" };
    // Máy tính cài một app là đủ, còn lại chỉ là lấy mã QR ở màn chính của app đó.
    return [
      { ...install, detail },
      { textKey: open.textKey, office: "openAndShowQr" },
      { textKey: pair.textKey, office: context.canScan ? "thenScan" : "thenPaste" },
    ];
  }
  const [install, start, pair] = installSteps("npm", context);
  return [
    { ...install, detail: { kind: "copy", text: SOURCE_COMMAND, guide: deskbyLinks.runGuide } },
    { ...start, detail: { kind: "copy", text: "node packages/cli/bin/paseo" } },
    pair,
  ];
}
