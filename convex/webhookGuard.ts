/**
 * Send-time check for webhook destinations. The saved link is validated when a rule is written, but a public name
 * can later point at an internal address, so the name is resolved again right before each send.
 */

export type Resolver = (host: string) => Promise<string[]>;

/** True for loopback, private, link-local, metadata, carrier-grade NAT, multicast and reserved addresses (IPv4 and IPv6). */
export function isBlockedIp(ip: string): boolean {
  const value = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const mapped = value.match(/^(?:0:0:0:0:0:ffff:|::ffff:)(.+)$/);
  if (mapped) {
    const rest = mapped[1];
    if (rest.includes(".")) return isBlockedIp(rest);
    const [hi, lo] = rest.split(":").map((part) => parseInt(part, 16));
    return isBlockedIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const v4 = value.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (value.includes(":")) {
    if (/^[0:]+1?$/.test(value)) return true; // :: and ::1
    return /^f[cd]/.test(value) || /^fe[89ab]/.test(value) || /^ff/.test(value) || value.startsWith("64:ff9b:");
  }
  return true; // not an address we understand
}

/** Looks the name up through a public DNS-over-HTTPS service, since this runtime has no direct DNS access. */
export const dohResolver: Resolver = async (host) => {
  const found: string[] = [];
  for (const type of ["A", "AAAA"]) {
    const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error("dns lookup failed");
    const data = (await response.json()) as { Answer?: { type: number; data: string }[] };
    for (const answer of data.Answer ?? []) if (answer.type === (type === "A" ? 1 : 28)) found.push(answer.data);
  }
  return found;
};

/** Returns a plain-words reason when the destination must not be called, or undefined when it is safe to send. Fails closed. */
export async function webhookBlockReason(rawUrl: string, resolve: Resolver = dohResolver): Promise<string | undefined> {
  let host: string;
  try { host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, ""); } catch { return "The webhook link doesn't look right."; }
  const blocked = "This address points to a private network, so nothing was sent.";
  if (/^[\d.]+$/.test(host) || host.includes(":")) return isBlockedIp(host) ? blocked : undefined;
  let ips: string[];
  try { ips = await resolve(host); } catch { return "Could not look up the address, so nothing was sent."; }
  if (ips.length === 0) return "Could not look up the address, so nothing was sent.";
  return ips.some(isBlockedIp) ? blocked : undefined;
}
