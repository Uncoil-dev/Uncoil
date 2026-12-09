/**
 * Email domains that anyone can sign up for. A workspace can never offer
 * join-by-domain on one of these, because sharing the domain says nothing
 * about working at the same company.
 */
const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "msn.com",
  "yahoo.com", "yahoo.co.uk", "ymail.com", "rocketmail.com", "aol.com", "icloud.com", "me.com", "mac.com",
  "proton.me", "protonmail.com", "pm.me", "tutanota.com", "tuta.io", "gmx.com", "gmx.de", "gmx.net",
  "web.de", "mail.com", "zoho.com", "yandex.com", "yandex.ru", "mail.ru", "qq.com", "163.com", "126.com",
  "hey.com", "fastmail.com", "duck.com", "hushmail.com", "inbox.com", "online.no", "live.no", "hotmail.no",
]);

/** The lower-cased domain of an email address, or null when the address has no usable domain. */
export function emailDomain(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  const domain = email.slice(at + 1).trim().toLowerCase().replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? domain : null;
}

/** True for free mail providers, including their subdomains (for example mail.gmail.com). */
export function isPublicEmailDomain(domain: string): boolean {
  const parts = domain.toLowerCase().split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    if (PUBLIC_EMAIL_DOMAINS.has(parts.slice(i).join("."))) return true;
  }
  return false;
}
