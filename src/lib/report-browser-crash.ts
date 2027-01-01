/** The public site has no Redis, so its errors go to the cloud app, which keeps the list for the hourly email. */
export const PUBLIC_SITE_HOST = "www.uncoil.dev";
export const CLOUD_CRASH_INTAKE = "https://eu.cloud.uncoil.dev/api/crash";

export function reportBrowserCrash(error: Error & { digest?: string }) {
  try {
    const publicSite = window.location.hostname === PUBLIC_SITE_HOST;
    const intake = publicSite ? CLOUD_CRASH_INTAKE : "/api/crash";
    const body = JSON.stringify({
      message: error.message,
      stack: error.stack,
      digest: error.digest,
      route: `${publicSite ? PUBLIC_SITE_HOST : ""}${window.location.pathname}`,
    });
    if (!navigator.sendBeacon?.(intake, body)) {
      void fetch(intake, { method: "POST", body, keepalive: true }).catch(() => {});
    }
  } catch {
    // Reporting must never break the error screen.
  }
}
