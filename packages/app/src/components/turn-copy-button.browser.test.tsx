import * as Clipboard from "expo-clipboard";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { within } from "@testing-library/dom";
import { UnistylesRuntime } from "react-native-unistyles";
import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import type { ToastApi } from "@/components/toast-host";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { i18n } from "@/i18n/i18next";
import { TurnCopyButton } from "./message";

let errors: string[] = [];
let copiedToasts: Array<string | undefined> = [];
const toast: ToastApi = {
  show: () => () => {},
  copied: (label) => copiedToasts.push(label),
  error: (message) => errors.push(message),
};

describe("TurnCopyButton", () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(async () => {
    await i18n.changeLanguage("en");
    await Clipboard.setStringAsync("");
    errors = [];
    copiedToasts = [];
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    flushSync(() => root.unmount());
    host.remove();
    await i18n.changeLanguage("en");
  });

  function render(getContent: () => string) {
    flushSync(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <ToastApiProvider api={toast}>
            <TurnCopyButton getContent={getContent} />
          </ToastApiProvider>
        </I18nextProvider>,
      ),
    );
  }

  function button(name = "Copy turn"): HTMLElement {
    return within(host).getByRole("button", { name });
  }

  it("highlights with a success check icon, triggers a copied toast, and keeps button size stable", async () => {
    render(() => "Hello from Deskby");
    const initialButton = button();
    const beforeRect = initialButton.getBoundingClientRect();
    expect(initialButton.querySelector('[data-icon="Copy"]')).not.toBeNull();

    await userEvent.click(initialButton);

    await vi.waitFor(() => {
      const copiedButton = button("Copied");
      const checkIcon = copiedButton.querySelector('[data-icon="Check"]');
      expect(checkIcon).not.toBeNull();
      expect(checkIcon?.getAttribute("color")).toBe(
        UnistylesRuntime.getTheme().colors.statusSuccess,
      );
    });

    const afterRect = button("Copied").getBoundingClientRect();
    expect(afterRect.width).toBeCloseTo(beforeRect.width, 1);
    expect(afterRect.height).toBeCloseTo(beforeRect.height, 1);
    expect(copiedToasts).toEqual([undefined]);
    expect(errors).toEqual([]);

    await vi.waitFor(() => expect(button()).toBeTruthy(), { timeout: 2500 });
  });

  it("uses Vietnamese labels when Vietnamese is active", async () => {
    await i18n.changeLanguage("vi");
    render(() => "Xin chào");

    await userEvent.click(button("Chép cả lượt"));
    await vi.waitFor(() => expect(button("Đã chép")).toBeTruthy());
    expect(copiedToasts).toEqual([undefined]);
  });

  it("reports an error toast and does not show Copied when clipboard write fails", async () => {
    vi.spyOn(Clipboard, "setStringAsync").mockResolvedValue(false);
    // Force plain-text path by making navigator.clipboard.write reject if present.
    if (navigator.clipboard && typeof navigator.clipboard.write === "function") {
      vi.spyOn(navigator.clipboard, "write").mockRejectedValue(new Error("denied"));
    }

    render(() => "Cannot copy");
    await userEvent.click(button());

    await vi.waitFor(() => expect(errors).toEqual(["Unable to copy"]));
    expect(copiedToasts).toEqual([]);
    expect(within(host).queryByRole("button", { name: "Copied" })).toBeNull();
  });
});
