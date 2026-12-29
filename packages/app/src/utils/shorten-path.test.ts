import { describe, expect, it } from "vitest";
import { fitPath, shortenPath } from "./shorten-path";

describe("shortenPath", () => {
  it("shortens a macOS home directory path", () => {
    expect(shortenPath("/Users/moboudra/dev/paseo")).toBe("~/dev/paseo");
  });

  it("shortens a Linux home directory path", () => {
    expect(shortenPath("/home/moboudra/dev/paseo")).toBe("~/dev/paseo");
  });

  it("leaves non-home absolute paths unchanged", () => {
    expect(shortenPath("/var/www/app")).toBe("/var/www/app");
  });

  it("leaves Windows paths unchanged", () => {
    expect(shortenPath("C:\\Users\\moboudra\\dev\\paseo")).toBe("C:\\Users\\moboudra\\dev\\paseo");
  });

  it("returns an empty string for null or undefined", () => {
    expect(shortenPath(null)).toBe("");
    expect(shortenPath(undefined)).toBe("");
  });

  it("returns an empty string for an empty string", () => {
    expect(shortenPath("")).toBe("");
  });
});

describe("fitPath", () => {
  it("keeps a path that fits", () => {
    expect(fitPath("F:\\Source_code\\Trai_nc_bot", 48)).toBe("F:\\Source_code\\Trai_nc_bot");
  });

  it("cuts the middle and keeps the last folder", () => {
    expect(fitPath("F:\\Source_code\\_AI_system\\Module\\extract_layer", 32)).toBe(
      "F:\\…\\Module\\extract_layer",
    );
    expect(fitPath("/mnt/data/projects/team/very/deep/app", 20)).toBe("/mnt/…/very/deep/app");
  });

  it("still names the last folder when it alone is too long", () => {
    expect(fitPath("C:\\a\\a-folder-with-a-very-long-name", 12)).toBe(
      "C:\\…\\a-folder-with-a-very-long-name",
    );
  });
});
