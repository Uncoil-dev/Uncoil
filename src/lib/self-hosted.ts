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

/** True only when this copy knows its public address and every address it knows is Uncoil's. A missing or invalid address is never Uncoil's cloud. */
export function isUncoilCloud(): boolean {
  const addresses = [process.env.SITE_URL, process.env.NEXT_PUBLIC_SITE_URL].filter((address) => address?.trim());
  return addresses.length > 0 && addresses.every((address) => isUncoilAddress(address) === true);
}

/**
 * Uncoil's own inbox or analytics id as a fallback setting, or undefined on a copy with another public address, so that copy never
 * reports to Uncoil. A copy that does not know its address keeps the fallback: Uncoil's cloud must not lose its alerts over a missing setting.
 */
export function uncoilOnly(fallback: string): string | undefined {
  return isUncoilAddress(process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL) === false ? undefined : fallback;
}
