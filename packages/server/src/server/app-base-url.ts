/** Pairing links open the download page, so a phone without Deskby finds the app there. */
export const DEFAULT_APP_BASE_URL = "https://github.com/Nguyenchitrai62/Deskby/releases/latest";

/** Paseo wrote its own web app here when it created config.json; that was never a choice. */
const PASEO_APP_BASE_URL = "https://app.paseo.sh";

export function resolveAppBaseUrl(configured: string | undefined): string {
  return !configured || configured.replace(/\/$/, "") === PASEO_APP_BASE_URL
    ? DEFAULT_APP_BASE_URL
    : configured;
}
