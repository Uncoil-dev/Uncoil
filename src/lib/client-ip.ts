/**
 * The caller's address for rate limits.
 *
 * Each proxy appends the address it saw to the end of `x-forwarded-for`, so
 * the left-most entries are whatever the client chose to send and can be
 * spoofed. We count from the right instead, skipping the proxies we run.
 *
 * - `UNCOIL_TRUSTED_PROXY_HOPS`: how many proxies in front of the app append
 *   to the header (default 1, the single reverse proxy). Use 2 when a CDN
 *   sits in front of that proxy as well.
 * - `UNCOIL_TRUST_CF_CONNECTING_IP=true`: use `cf-connecting-ip` first. Only
 *   set it when every request reaches the app through that CDN, otherwise a
 *   client can send the header itself.
 */
export function getClientIp(headers: Headers, fallback = "unknown"): string {
  if (process.env.UNCOIL_TRUST_CF_CONNECTING_IP === "true") {
    const cf = headers.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }

  const hops = Number.parseInt(process.env.UNCOIL_TRUSTED_PROXY_HOPS ?? "1", 10);
  const trusted = Number.isInteger(hops) && hops >= 1 ? hops : 1;
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (chain.length === 0) return headers.get("x-real-ip")?.trim() || fallback;
  return chain[Math.max(0, chain.length - trusted)];
}
