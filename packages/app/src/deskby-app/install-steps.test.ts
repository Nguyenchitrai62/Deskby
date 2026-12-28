import { afterEach, describe, expect, it } from "vitest";
import { applyDeskbyName, i18n, loadLocale } from "@/i18n/i18next";
import { DESKBY_INSTALL_METHODS, deskbyInstallSteps } from "./install-steps";
import { deskbyText } from "./text";

const CONTEXTS = [
  { canScan: false, onPhone: false },
  { canScan: true, onPhone: true },
];

describe("hướng dẫn cài ở màn chào", () => {
  afterEach(async () => {
    globalThis.__DESKBY_APP__ = undefined;
    await i18n.changeLanguage("en");
  });

  it("máy tính thì tải, điện thoại thì cho địa chỉ để mở ở máy tính", () => {
    const [onComputer, onPhone] = CONTEXTS.map(
      (context) => deskbyInstallSteps("windows", context)[0].detail,
    );
    expect(onComputer).toEqual({ kind: "download" });
    expect(onPhone).toEqual({
      kind: "copy",
      text: "github.com/Nguyenchitrai62/Deskby/releases/latest",
      copies: "https://github.com/Nguyenchitrai62/Deskby/releases/latest",
    });
  });

  it("Windows chỉ có ba bước: cài app, mở mã QR, quét hoặc dán link", () => {
    const [web, phone] = CONTEXTS.map((context) => deskbyInstallSteps("windows", context));
    const wording = (steps: typeof web) => steps.map((step) => step.deskby);
    expect(wording(web)).toEqual([undefined, "openAndShowQr", "thenPaste"]);
    expect(wording(phone)).toEqual([undefined, "openAndShowQr", "thenScan"]);
  });

  it("không chỗ nào còn bảo tải hay cài Paseo, ở cả hai ngôn ngữ", async () => {
    globalThis.__DESKBY_APP__ = {} as never;
    applyDeskbyName();
    await loadLocale("vi");
    const steps = [...DESKBY_INSTALL_METHODS, ...DESKBY_INSTALL_METHODS].flatMap((method, index) =>
      deskbyInstallSteps(method, CONTEXTS[index < DESKBY_INSTALL_METHODS.length ? 0 : 1]),
    );
    expect(JSON.stringify(steps)).not.toMatch(/paseo\.sh|@getpaseo|getpaseo\/paseo/);
    for (const language of ["en", "vi"]) {
      await i18n.changeLanguage(language);
      const shown = [
        i18n.t("onboarding.title"),
        i18n.t("onboarding.alreadyRunning"),
        i18n.t("devices.invite.shareHint"),
        ...steps.map((step) =>
          step.deskby ? deskbyText(step.deskby, language) : i18n.t(step.textKey, { label: "x" }),
        ),
      ].join("\n");
      expect(shown).toContain("Deskby");
      expect(shown).not.toContain("Paseo");
    }
  });
});
