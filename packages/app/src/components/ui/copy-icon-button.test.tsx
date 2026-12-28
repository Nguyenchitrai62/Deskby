/**
 * @vitest-environment jsdom
 */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import type { ToastApi } from "@/components/toast-host";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { i18n } from "@/i18n/i18next";

const { hapticsNotification, theme, touchHapticsState } = vi.hoisted(() => ({
  hapticsNotification: vi.fn(() => Promise.resolve()),
  touchHapticsState: { enabled: true },
  theme: {
    spacing: { 1: 4, 2: 8 },
    fontSize: { sm: 12 },
    fontWeight: { normal: "400" as const },
    borderRadius: { md: 6 },
    colors: {
      foregroundMuted: "#muted",
      statusSuccess: "#status-success",
      statusSuccessTint: "#status-success-tint",
    },
  },
}));

vi.mock("expo-haptics", () => ({
  NotificationFeedbackType: { Success: "success" },
  notificationAsync: hapticsNotification,
}));

vi.mock("@/constants/touch-timing", () => ({
  get supportsTouchHaptics() {
    return touchHapticsState.enabled;
  },
}));

vi.mock("@/constants/layout", () => ({
  useIsCompactFormFactor: () => true,
}));

vi.mock("react-native", () => ({
  View: ({
    children,
    style,
    dataSet: _dataSet,
    ...props
  }: React.PropsWithChildren<Record<string, unknown>>) => {
    const flat = Array.isArray(style)
      ? Object.assign({}, ...style.flat(Infinity).filter(Boolean))
      : (style as Record<string, unknown> | undefined);
    return React.createElement(
      "div",
      {
        ...props,
        "data-bg": flat?.backgroundColor,
        "data-opacity": flat?.opacity,
      },
      children,
    );
  },
  Text: ({ children, style }: React.PropsWithChildren<{ style?: Record<string, unknown> }>) =>
    React.createElement("span", { "data-color": style?.color }, children),
}));

vi.mock("react-native-unistyles", () => ({
  StyleSheet: {
    create: (factory: (value: typeof theme) => unknown) => factory(theme),
  },
  withUnistyles:
    (
      Component: React.ComponentType<Record<string, unknown>>,
      mapper?: (value: typeof theme) => Record<string, unknown>,
    ) =>
    ({ uniProps, ...props }: Record<string, unknown>) => {
      const mapping =
        (uniProps as ((value: typeof theme) => Record<string, unknown>) | undefined) ?? mapper;
      const themedProps = mapping ? mapping(theme) : {};
      return React.createElement(Component, { ...props, ...themedProps });
    },
}));

vi.mock("@/components/ui/pane-content-toolbar", () => ({
  paneContentToolbarIconSize: () => 16,
  ToolbarButton: ({
    children,
    label,
    onPress,
    style,
  }: React.PropsWithChildren<{
    label: string;
    onPress: () => void;
    style?: unknown;
  }>) => {
    const flat = Array.isArray(style)
      ? Object.assign({}, ...style.flat(Infinity).filter(Boolean))
      : (style as Record<string, unknown> | undefined);
    return React.createElement(
      "button",
      {
        type: "button",
        "aria-label": label,
        "data-width": flat?.width,
        "data-opacity": flat?.opacity,
        onClick: onPress,
      },
      children,
    );
  },
}));

vi.mock("@/components/ui/icon-button-chrome", () => ({
  smallIconButtonChromeFrameSize: () => 32,
}));

vi.stubGlobal("React", React);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

import { BlockCopyButton } from "@/components/markdown/block-copy-button";

describe("CopyIconButton / BlockCopyButton feedback", () => {
  let host: HTMLDivElement;
  let root: Root;
  let errors: string[];
  let copiedToasts: Array<string | undefined>;
  let toast: ToastApi;

  beforeEach(async () => {
    vi.useFakeTimers();
    await i18n.changeLanguage("en");
    hapticsNotification.mockClear();
    touchHapticsState.enabled = true;
    errors = [];
    copiedToasts = [];
    toast = {
      show: () => () => {},
      copied: (label) => copiedToasts.push(label),
      error: (message) => errors.push(message),
    };
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    await i18n.changeLanguage("en");
  });

  function renderButton(onCopy: () => Promise<boolean>, visible = true) {
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ToastApiProvider api={toast}>
            <BlockCopyButton onCopy={onCopy} visible={visible} label="Copy code" />
          </ToastApiProvider>
        </I18nextProvider>,
      );
    });
  }

  it("shows a green Copied pill, toast, and haptics on success, stays visible, then resets", async () => {
    const onCopy = vi.fn(async () => true);
    renderButton(onCopy, true);

    const btn = host.querySelector("button");
    expect(btn?.getAttribute("aria-label")).toBe("Copy code");
    expect(btn?.querySelector('[data-icon="Copy"]')?.getAttribute("color")).toBe("#muted");

    await act(async () => {
      btn?.click();
      await Promise.resolve();
    });

    expect(copiedToasts).toEqual([undefined]);
    expect(hapticsNotification).toHaveBeenCalledWith("success");
    expect(btn?.getAttribute("aria-label")).toBe("Copied");
    expect(btn?.getAttribute("data-width")).toBe("auto");
    expect(btn?.textContent).toContain("Copied");
    expect(btn?.querySelector('[data-icon="Check"]')?.getAttribute("color")).toBe(
      "#status-success",
    );
    expect(btn?.querySelector('[data-bg="#status-success-tint"]')).not.toBeNull();

    // Remains visible even if hover ends while copied feedback is active.
    renderButton(onCopy, false);
    expect(host.querySelector("button")?.getAttribute("data-opacity")).toBe("1");

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(host.querySelector("button")?.getAttribute("aria-label")).toBe("Copy code");
    expect(host.querySelector("button")?.textContent).toBe("");
    expect(host.querySelector("button")?.getAttribute("data-opacity")).toBe("0");
    expect(errors).toEqual([]);
  });

  it("renders Vietnamese Đã chép pill when Vietnamese language is active", async () => {
    await i18n.changeLanguage("vi");
    renderButton(async () => true, true);

    await act(async () => {
      host.querySelector("button")?.click();
      await Promise.resolve();
    });

    const btn = host.querySelector("button");
    expect(btn?.getAttribute("aria-label")).toBe("Đã chép");
    expect(btn?.textContent).toContain("Đã chép");
    expect(copiedToasts).toEqual([undefined]);
  });

  it("shows an error toast and skips success feedback when clipboard write fails", async () => {
    renderButton(async () => false, true);

    await act(async () => {
      host.querySelector("button")?.click();
      await Promise.resolve();
    });

    expect(errors).toEqual(["Unable to copy"]);
    expect(copiedToasts).toEqual([]);
    expect(hapticsNotification).not.toHaveBeenCalled();
    expect(host.querySelector("button")?.getAttribute("aria-label")).toBe("Copy code");
    expect(host.querySelector("button")?.textContent).toBe("");
  });
});
