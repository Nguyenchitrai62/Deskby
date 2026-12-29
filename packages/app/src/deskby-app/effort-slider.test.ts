import { expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Text: "Text", View: "View" }));
vi.mock("react-native-unistyles", () => ({
  StyleSheet: { create: () => ({}) },
  withUnistyles: (component: unknown) => component,
}));
vi.mock("@/components/ui/press-highlight", () => ({ PressHighlight: () => null }));
vi.mock("@/components/ui/stepped-slider", () => ({ SteppedSlider: () => null }));

import { stepEffort } from "./effort-slider";

const choices = ["low", "medium", "high"].map((value) => ({ value, label: value }));

it("mũi tên đổi sang mức kế bên và dừng ở hai đầu", () => {
  expect(stepEffort(choices, "medium", "ArrowRight")).toBe("high");
  expect(stepEffort(choices, "medium", "ArrowUp")).toBe("high");
  expect(stepEffort(choices, "medium", "ArrowLeft")).toBe("low");
  expect(stepEffort(choices, "high", "ArrowRight")).toBeNull();
  expect(stepEffort(choices, "low", "ArrowDown")).toBeNull();
});
