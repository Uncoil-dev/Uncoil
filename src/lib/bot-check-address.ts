/**
 * Better Auth's bot check sends its hosted service the whole address of the page it runs on. On
 * the sign-in page that address holds the page the person came from, such as a link to one run,
 * on the reset page it holds the reset token, and inside the app it holds project and run ids.
 * The library has no setting for it, so the address is shortened in the request itself.
 */

/** The site and the first part of the path: "https://eu.cloud.uncoil.dev/dashboard". */
export function shortAddress(address: string): string {
  const { origin, pathname } = new URL(address);
  return `${origin}/${pathname.split("/")[1]}`;
}

/**
 * Wraps the browser's fetch once. Call it before the bot check loads. False when the browser or an
 * extension has locked fetch: the bot check must then stay off, because it would send the whole address.
 */
export function shortenBotCheckAddress(target: { fetch: typeof fetch } = globalThis): boolean {
  const original = target.fetch;
  if ("shortensBotCheckAddress" in original) return true;
  const wrapped: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.split(/[?#]/)[0].endsWith("/identify")) return original.call(target, input, init);
    // A body in another shape throws here. The library then signs in without the identification, and no address leaves.
    const body = JSON.parse(init?.body as string) as { url: string };
    return original.call(target, input, { ...init, body: JSON.stringify({ ...body, url: shortAddress(body.url) }) });
  };
  try {
    target.fetch = Object.assign(wrapped, { shortensBotCheckAddress: true });
    // An extension's setter can ignore the change without an error.
    return target.fetch === wrapped;
  } catch {
    return false;
  }
}
