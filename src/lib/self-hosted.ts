/**
 * Whether this copy of Uncoil runs on someone's own servers. Kept free of imports so Convex and the web app share one rule.
 */

/** The plan every project has on a self-hosted copy. It is worked out on each read and never stored. */
export const SELF_HOSTED_TIER = "self-hosted";

const UNCOIL_DOMAINS = ["uncoil.dev", "tracify.tech"];

/** True for an address on one of Uncoil's own domains, false for any other address, null when there is no usable address. */
export function isUncoilAddress(address: string | undefined): boolean | null {
  if (!address?.trim()) return null;
  try {
    const host = new URL(address.trim()).hostname.replace(/\.+$/, "");
    if (!host) return null;
    return UNCOIL_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return null;
  }
}

/**
 * The one switch that lifts the plan limits. It counts only when it is spelled exactly "true", the copy knows its own public address,
 * no address it knows is Uncoil's, and it holds no Stripe secret. Uncoil's cloud fails the last two on its own, so a wrong or
 * missing setting there leaves every plan as it is.
 */
export function isSelfHosted(): boolean {
  if (process.env.UNCOIL_SELF_HOSTED !== "true") return false;
  if (process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SYNC_SECRET || process.env.STRIPE_WEBHOOK_SECRET) return false;
  const addresses = [process.env.SITE_URL, process.env.NEXT_PUBLIC_SITE_URL].filter((address) => address?.trim());
  return addresses.length > 0 && addresses.every((address) => isUncoilAddress(address) === false);
}

/** Why a copy on its own address does not count as self-hosted, in words its owner can act on, or null when it does count. */
export function selfHostedProblem(): string | null {
  if (isSelfHosted()) return null;
  const value = process.env.UNCOIL_SELF_HOSTED;
  if (value !== "true") return `UNCOIL_SELF_HOSTED must be exactly "true" to run on your own address. It is ${value ? JSON.stringify(value) : "not set"}.`;
  const stripe = (["STRIPE_SECRET_KEY", "STRIPE_SYNC_SECRET", "STRIPE_WEBHOOK_SECRET"] as const).filter((name) => process.env[name]);
  if (stripe.length) return `UNCOIL_SELF_HOSTED does not count while a Stripe secret is set. Remove ${stripe.join(" and ")}.`;
  for (const name of ["NEXT_PUBLIC_SITE_URL", "SITE_URL"] as const) {
    const address = process.env[name];
    if (!address?.trim()) continue;
    if (isUncoilAddress(address) === null) return `${name} must be a full address such as https://traces.example.com. It is ${JSON.stringify(address)}.`;
    if (isUncoilAddress(address)) return `${name} is one of Uncoil's own addresses (${address}). Set it to the address of your copy.`;
  }
  return "NEXT_PUBLIC_SITE_URL must be the full public address of your copy, such as https://traces.example.com.";
}

/**
 * Whether the daily clean-up may delete history because of a plan. Always on Uncoil's cloud. Never on a copy at another address, or on one
 * that has the switch but no usable address: a mistyped or lost setting there must not cost anyone their history. The window a project
 * chose itself still applies.
 */
export function planDeletesHistory(): boolean {
  const addresses = [process.env.SITE_URL, process.env.NEXT_PUBLIC_SITE_URL].map(isUncoilAddress);
  if (addresses.includes(true)) return true;
  return !addresses.includes(false) && !process.env.UNCOIL_SELF_HOSTED?.trim();
}

/**
 * True when every address this copy knows is Uncoil's. Without a usable address it is Uncoil's cloud only when it also syncs paid plans
 * with Stripe, so a missing setting there does not lock our own admins out.
 */
export function isUncoilCloud(): boolean {
  const known = [process.env.SITE_URL, process.env.NEXT_PUBLIC_SITE_URL].map(isUncoilAddress).filter((own) => own !== null);
  return known.length > 0 ? known.every(Boolean) : Boolean(process.env.STRIPE_SYNC_SECRET);
}

/**
 * Uncoil's own inbox or analytics id as a fallback setting, or undefined on a copy with another public address, so that copy never
 * reports to Uncoil. A copy that does not know its address, or knows one of Uncoil's, keeps the fallback: Uncoil's cloud must not lose its
 * alerts over a missing or stray setting.
 */
export function uncoilOnly(fallback: string): string | undefined {
  const addresses = [process.env.SITE_URL, process.env.NEXT_PUBLIC_SITE_URL].map(isUncoilAddress);
  return addresses.includes(false) && !addresses.includes(true) ? undefined : fallback;
}
