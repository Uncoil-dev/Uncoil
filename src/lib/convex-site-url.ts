/**
 * Base URL of the Convex deployment's HTTP actions. They are served on the `.convex.site` host only;
 * the `.convex.cloud` client URL answers 404 for them.
 */
export function convexSiteUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  const site = env.NEXT_PUBLIC_CONVEX_SITE_URL?.trim();
  if (site) return site.replace(/\/$/, "");
  return env.NEXT_PUBLIC_CONVEX_URL?.trim().replace(/\/$/, "").replace(/\.convex\.cloud$/, ".convex.site") || undefined;
}
