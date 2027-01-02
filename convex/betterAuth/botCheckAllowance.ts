const PAYMENT_REQUIRED = 402;
const UNAVAILABLE = 503;
const wrapped = new WeakSet<typeof fetch>();

/**
 * Better Auth's bot check has a monthly allowance. Its plugin lets people through when the service is down or too busy,
 * but turns a "payment required" answer into "Access denied." for sign-up, and ends a session that is being renewed.
 * The plugin takes no fetch of its own, so this changes the global one for that single answer from that single service:
 * the plugin then treats a used-up allowance as an outage. Cloudflare's check and the limits per address stay on.
 */
export function treatUsedUpAllowanceAsOutage(apiUrl: string) {
  const send = globalThis.fetch;
  if (wrapped.has(send)) return;
  const checked: typeof fetch = async (input, init) => {
    const response = await send(input, init);
    if (response.status !== PAYMENT_REQUIRED) return response;
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(`${apiUrl}/api/`)) return response;
    console.error("[auth] the bot check's monthly allowance is used up, letting people through without it");
    return new Response(null, { status: UNAVAILABLE });
  };
  wrapped.add(checked);
  globalThis.fetch = checked;
}
