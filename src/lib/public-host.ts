/** Which typed host names our server may call. Shared by alert webhooks and customers' own model connections. Pure. */

const INTERNAL_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".corp", ".intranet", ".home", ".home.arpa", ".private"];
/** Public DNS services that turn any name into the IP address written inside it, so they can point at private ranges. */
const WILDCARD_DNS_HOSTS = ["nip.io", "sslip.io", "xip.io", "localtest.me", "lvh.me", "traefik.me"];
const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

const cleanHost = (hostname: string) => hostname.toLowerCase().replace(/\.+$/, "");
const wildcardDns = (host: string) => WILDCARD_DNS_HOSTS.find((name) => host === name || host.endsWith(`.${name}`));

/** True for local and private names, numeric addresses, and names from a service that can point anywhere. */
export function isInternalHost(hostname: string) {
  const host = cleanHost(hostname);
  return host === "localhost" || !host.includes(".") || host.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(host) || INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix)) || Boolean(wildcardDns(host));
}

/** True for a name such as models.203.0.113.9.sslip.io: a wildcard DNS name that spells out exactly one address, and a public one. */
export function isPublicWildcardHost(hostname: string) {
  const host = cleanHost(hostname);
  const service = wildcardDns(host);
  if (!service || service === "localtest.me" || service === "lvh.me") return false;
  const numbers = host.slice(0, -service.length).match(/\d+/g) ?? [];
  const address = host.slice(0, -service.length - 1).match(/(?:^|[.-])(\d{1,3})[.-](\d{1,3})[.-](\d{1,3})[.-](\d{1,3})$/);
  if (!address || numbers.length !== 4 || address.slice(1).some((part) => Number(part) > 255)) return false;
  return !PRIVATE_V4.some((range) => range.test(`${address.slice(1).map(Number).join(".")}.`));
}
