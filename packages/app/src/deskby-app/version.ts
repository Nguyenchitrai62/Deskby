import deskby from "./version.json";
import { isDeskbyApp } from "./index";
import { resolveAppVersion } from "@/utils/app-version";

const REPOSITORY = "https://github.com/Nguyenchitrai62/Deskby";

/**
 * The version people see. Hosts still get `resolveAppVersion()`, the Paseo version this app is built
 * on, because that is what decides which features the two sides can use together.
 */
export function resolveShownVersion(): string | null {
  return isDeskbyApp() ? deskby.version : resolveAppVersion();
}

export const deskbyLinks = {
  repository: REPOSITORY,
  releases: `${REPOSITORY}/releases/latest`,
  runGuide: `${REPOSITORY}#run-it`,
  newIssue: `${REPOSITORY}/issues/new`,
  changelog: `${REPOSITORY}/blob/main/CHANGELOG.md`,
  changelogSource: "https://raw.githubusercontent.com/Nguyenchitrai62/Deskby/main/CHANGELOG.md",
};
