export const CONSENT_VERSION = "2026-12-19";
export type ConsentState = { version: string; analytics: boolean; marketing: boolean };
export const CONSENT_KEY = "uncoil.consent";
// Analytics and marketing are opt-in: nothing optional runs until the visitor accepts in the consent banner.
export const defaultConsent: ConsentState = { version: CONSENT_VERSION, analytics: false, marketing: false };

export const CONSENT_EVENT = "uncoil:consent" as const;
export type ConsentEvent = CustomEvent<ConsentState>;

/**
 * The choice is also kept in a cookie on the shared parent domain, so one answer on
 * www.uncoil.dev covers the cloud app (and the other way round). Elsewhere the cookie
 * stays on its own host. The cookie wins over local storage because it is the copy
 * every host updates.
 */
export const CONSENT_COOKIE = "uncoil_consent";
const CONSENT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function consentCookieDomain(hostname: string): string | undefined {
  return hostname === "uncoil.dev" || hostname.endsWith(".uncoil.dev") ? ".uncoil.dev" : undefined;
}

function readConsentCookie(): string | null {
  try {
    for (const part of (window.document?.cookie ?? "").split(";")) {
      const [name, ...rest] = part.trim().split("=");
      if (name === CONSENT_COOKIE) return decodeURIComponent(rest.join("="));
    }
  } catch { /* cookies blocked */ }
  return null;
}

function readStoredConsent(): string | null {
  const cookie = readConsentCookie();
  if (cookie) return cookie;
  try { return window.localStorage.getItem(CONSENT_KEY); } catch { return null; }
}

export function hasCurrentConsent(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = readStoredConsent();
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<ConsentState>;
    return parsed?.version === CONSENT_VERSION && typeof parsed.analytics === "boolean" && typeof parsed.marketing === "boolean";
  } catch { return false; }
}

export function readConsent(): ConsentState {
  if (typeof window === "undefined") return defaultConsent;
  try {
    const parsed = JSON.parse(readStoredConsent() || "null") as Partial<ConsentState> | null;
    if (!parsed || parsed.version !== CONSENT_VERSION) return defaultConsent;
    return { version: CONSENT_VERSION, analytics: parsed.analytics === true, marketing: parsed.marketing === true };
  } catch { return defaultConsent; }
}

export function writeConsent(value: Omit<ConsentState, "version">) {
  const next = { version: CONSENT_VERSION, ...value };
  try { window.localStorage.setItem(CONSENT_KEY, JSON.stringify(next)); } catch { /* private browsing / blocked storage */ }
  try {
    const domain = consentCookieDomain(window.location.hostname);
    window.document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(next))}; Max-Age=${CONSENT_COOKIE_MAX_AGE}; Path=/; SameSite=Lax; Secure${domain ? `; Domain=${domain}` : ""}`;
  } catch { /* cookies blocked */ }
  window.dispatchEvent(new CustomEvent<ConsentState>(CONSENT_EVENT, { detail: next }));
  return next;
}
