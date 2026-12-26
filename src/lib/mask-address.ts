/** Stands in for the part of a saved address that stays on the server. */
export const HIDDEN = "••••";

/** Hosts whose subdomain only names a region or company. Elsewhere it can be the secret itself, so it is hidden. */
const READABLE_HOST = /^(hooks\.slack\.com|discord(app)?\.com|[\w.-]+\.(webhook\.office|logic\.azure)\.com)(:\d+)?$/;

export function maskHost(host: string) {
  if (READABLE_HOST.test(host)) return host;
  // An encoded or look-alike dot would make the secret part read as the main domain.
  if (/[^\w.:•[\]-]/.test(host)) return HIDDEN;
  return host.split(".").map((label, i, labels) => (i < labels.length - 2 ? HIDDEN : label)).join(".");
}

/**
 * What the browser sees of a saved webhook address: where it goes, never the part that lets someone post to it.
 * The result still looks like an address of the same service, so forms that check the host accept it.
 */
export function maskAddress(address: string) {
  const [, scheme = "https:", rest = ""] = /^(\w+:)?[\\/]*([\s\S]*)$/.exec(address.trim()) ?? [];
  // Read by hand: a URL parser would turn the hidden part of an already masked host into punycode.
  const host = maskHost((rest.split(/[/?#\\]/)[0].split("@").pop() ?? "").toLowerCase());
  return `${scheme.toLowerCase()}//${host}${/^hooks\.slack\.com(:|$)/.test(host) ? "/services" : ""}/${HIDDEN}`;
}

/** True when a form sent back the masked address it was shown, which means "leave the saved one alone". */
export function isMasked(value: string | undefined): value is string {
  return Boolean(value) && maskAddress(value!.trim()) === value!.trim();
}

/** Refuses a masked address, or one edited by hand, where a real one is needed. */
export function refuseMasked(value: string) {
  if (value.includes(HIDDEN)) throw new Error("Part of this address is hidden. Paste the full address.");
}

/** Hides every address inside a stored error message. */
export function maskAddressesIn(text: string) {
  return text.replace(/\w+:\/\/\S+/g, maskAddress);
}

/** First letter and domain, for people who can see that alerts go by email but may not change them. */
export function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  return `${email.slice(0, Math.min(1, at - 1))}${HIDDEN}${email.slice(at)}`;
}
