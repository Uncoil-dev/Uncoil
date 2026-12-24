/** Paths the cloud host serves. Anything else on that host is redirected to the public site. */
export const CLOUD_APP_PREFIXES = [
  "/dashboard",
  "/dash",
  "/playground",
  "/onboarding",
  "/sign-in",
  "/sign-up",
  "/sign-out",
  "/forgot-password",
  "/reset-password",
  "/accept-invitation",
  "/cli",
  "/share",
  "/pricing/checkout",
  "/auth/error",
  "/auth/callback",
  "/cloud/mode",
  "/admin",
  "/demo",
  "/health-report/r",
];

export function matchesPrefix(pathname: string, prefixes: readonly string[]) {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function isCloudAppPath(pathname: string) {
  return matchesPrefix(pathname, CLOUD_APP_PREFIXES);
}
