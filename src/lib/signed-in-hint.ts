import { isRegionAvailable, parseUncoilRegion, type UncoilRegionId } from "@/lib/regions";

/**
 * The sign-in cookie belongs to the regional cloud host, so the public site cannot see it.
 * The cloud host also writes this small cookie on the shared parent domain. It holds only the
 * region id ("eu"), never a token, so the public site can show "Dashboard" and skip the region
 * step. It is a hint: the cloud host still checks the real session on every request.
 */
export const SIGNED_IN_HINT_COOKIE = "uncoil_signed_in";

/** Thirty days, the same as the sign-in cookie. */
export const SIGNED_IN_HINT_MAX_AGE = 60 * 60 * 24 * 30;

/** Shared with the public site only on the production domain; elsewhere the cookie stays on its host. */
export function hintCookieDomain(hostname: string): string | undefined {
  return hostname === "uncoil.dev" || hostname.endsWith(".uncoil.dev") ? ".uncoil.dev" : undefined;
}

export function hasSessionCookie(cookieNames: string[]): boolean {
  return cookieNames.some((name) => name.endsWith("session_token"));
}

/** The signed-in region from a cookie value, or null when it is missing, unknown or not offered. */
export function parseSignedInRegion(value: string | null | undefined): UncoilRegionId | null {
  const region = parseUncoilRegion(value);
  return region && isRegionAvailable(region) ? region : null;
}

/** Reads the hint from a `document.cookie` style string. */
export function readSignedInRegion(cookieHeader: string): UncoilRegionId | null {
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SIGNED_IN_HINT_COOKIE) return parseSignedInRegion(rest.join("="));
  }
  return null;
}

/** Removes the hint in the browser, on the shared domain and on the current host. */
export function clearSignedInHint() {
  if (typeof document === "undefined") return;
  const domain = hintCookieDomain(window.location.hostname);
  const expired = `${SIGNED_IN_HINT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
  if (domain) document.cookie = `${expired}; Domain=${domain}`;
  document.cookie = expired;
}
