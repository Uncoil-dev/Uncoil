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
  "hey.com", "fastmail.com", "duck.com", "hushmail.com", "inbox.com", "online.no", "protonmail.ch",
  "t-online.de", "freenet.de", "orange.fr", "free.fr", "laposte.net", "sfr.fr", "libero.it", "virgilio.it", "tiscali.it",
  "seznam.cz", "wp.pl", "o2.pl", "onet.pl", "interia.pl", "bluewin.ch", "telenet.be", "skynet.be", "ziggo.nl", "kpnmail.nl",
  "btinternet.com", "sky.com", "virginmedia.com", "comcast.net", "att.net", "verizon.net", "sbcglobal.net", "cox.net",
  "shaw.ca", "rogers.com", "bigpond.com", "naver.com", "daum.net", "hanmail.net", "sina.com", "foxmail.com", "yeah.net",
  "aliyun.com", "rediffmail.com", "uol.com.br", "bol.com.br", "abv.bg", "inbox.lv", "mail.ee", "telia.com", "bredband.net",
  // Throwaway inboxes: anyone can read them, so a confirmed address there proves nothing.
  "mailinator.com", "guerrillamail.com", "sharklasers.com", "10minutemail.com", "temp-mail.org", "tempmail.com",
  "yopmail.com", "trashmail.com", "getnada.com", "dispostable.com", "maildrop.cc", "throwawaymail.com", "mailnesia.com",
]);

/** Providers that run the same free service under many country endings (hotmail.fr, yahoo.co.jp, gmx.at). */
const PUBLIC_PROVIDER_NAMES = new Set(["gmail", "googlemail", "hotmail", "outlook", "live", "msn", "windowslive", "yahoo", "ymail", "aol", "gmx", "protonmail", "yandex", "zoho", "mail", "web"]);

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
  // name + a country ending of one or two short parts, such as hotmail.fr or yahoo.co.uk.
  const ending = parts.slice(1);
  if (PUBLIC_PROVIDER_NAMES.has(parts[0]) && ending.length >= 1 && ending.length <= 2 && ending.every((part) => part.length <= 3)) return true;
  for (let i = 0; i < parts.length - 1; i++) {
    if (PUBLIC_EMAIL_DOMAINS.has(parts.slice(i).join("."))) return true;
  }
  return false;
}
