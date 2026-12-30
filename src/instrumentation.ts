import { isSelfHosted, isUncoilAddress, selfHostedProblem } from "@/lib/self-hosted";
import { parseUncoilRegion, UNCOIL_REGIONS } from "@/lib/regions";

// Every dynamic import in this file sits inside a `NEXT_RUNTIME === "nodejs"` branch. Webpack (`npm run dev`)
// also compiles the file for the edge runtime, and an early return is not enough for it to leave out
// Node-only modules such as redis and node:fs.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { init } = await import("@uncoil.dev/sdk");
    init();
  }

  // The managed local Playwright server runs the production bundle against the
  // local test origin. Keep the real cloud validation intact while allowing the
  // repository-owned test launcher to provide its isolated fixture environment.
  if (process.env.PLAYWRIGHT_LOCAL_SERVER === "1") return;

  const deploymentKind = (process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND ?? process.env.NEXT_PUBLIC_TRACIFY_DEPLOYMENT_KIND) ?? "marketing";
  if (deploymentKind !== "cloud") return;

  const required = [
    "NEXT_PUBLIC_UNCOIL_REGION",
    "UNCOIL_REGION",
    "NEXT_PUBLIC_SITE_URL",
    "NEXT_PUBLIC_CONVEX_URL",
    "NEXT_PUBLIC_CONVEX_SITE_URL",
    "UNCOIL_API_KEY_HASH_SECRET",
    "REDIS_URL",
    "INNGEST_EVENT_KEY",
  ] as const;
  const analytics = ["CLICKHOUSE_URL", "CLICKHOUSE_USER", "CLICKHOUSE_PASSWORD"];
  const missing = [...required, ...analytics].filter((name) => !(process.env[name] ?? process.env[name.replace("UNCOIL_", "TRACIFY_")])?.trim());
  if (missing.length) {
    throw new Error(`Regional cloud deployment is missing required environment variables: ${missing.join(", ")}`);
  }

  const publicRegion = parseUncoilRegion((process.env.NEXT_PUBLIC_UNCOIL_REGION ?? process.env.NEXT_PUBLIC_TRACIFY_REGION));
  const serverRegion = parseUncoilRegion((process.env.UNCOIL_REGION ?? process.env.TRACIFY_REGION));
  if (!publicRegion || publicRegion !== serverRegion) {
    throw new Error("NEXT_PUBLIC_UNCOIL_REGION and UNCOIL_REGION must identify the same supported region");
  }

  const expectedOrigin = UNCOIL_REGIONS[publicRegion].origin;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  // Outside production, allow a localhost origin. Pinning NEXT_PUBLIC_SITE_URL to the
  // regional host on a developer machine makes the app treat production as its own
  // origin, so post-authentication redirects leave localhost for the live site.
  const isLocalOrigin =
    process.env.NODE_ENV !== "production" &&
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(siteUrl ?? "");
  // Staging and PR preview copies run on their own hosts. Opt in explicitly with
  // UNCOIL_ENVIRONMENT=staging; production never sets it.
  const isStagingOrigin =
    (process.env.UNCOIL_ENVIRONMENT ?? process.env.TRACIFY_ENVIRONMENT) === "staging" &&
    /^https:\/\/(staging|pr-\d+\.preview)\.eu\.cloud\.(uncoil\.dev|tracify\.tech)$/.test(siteUrl ?? "");
  // The EU cloud app is moving to uncoil.dev; accept the new origin until the
  // regional config switches over.
  const isUncoilOrigin = publicRegion === "eu" && siteUrl === "https://eu.cloud.uncoil.dev";
  // A self-hosted copy runs on its own address.
  if (siteUrl !== expectedOrigin && !isLocalOrigin && !isStagingOrigin && !isUncoilOrigin && !isSelfHosted()) {
    // Another address means someone's own copy, so say what stops it from running as one.
    if (isUncoilAddress(siteUrl) === false || process.env.UNCOIL_SELF_HOSTED?.trim()) throw new Error(selfHostedProblem() ?? "This copy is not set up to run on its own address.");
    throw new Error(`NEXT_PUBLIC_SITE_URL must be ${expectedOrigin} for the ${publicRegion.toUpperCase()} deployment`);
  }

  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { keepLivePricesFresh } = await import("@/lib/live-prices");
    void keepLivePricesFresh();
  }

  // Self-hosted Inngest does not re-sync a healthy app, so each deploy pushes its
  // own function list. Only with a pinned origin, or the loopback URL gets registered.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production" && process.env.INNGEST_SERVE_ORIGIN?.trim()) {
    const { syncInngestFunctions } = await import("@/lib/inngest-self-sync");
    void syncInngestFunctions();
  }
}

export async function onRequestError(
  error: unknown,
  request: { path: string },
) {
  if (process.env.PLAYWRIGHT_LOCAL_SERVER === "1" || process.env.NODE_ENV !== "production") return;
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const err = error instanceof Error ? error : new Error(String(error));
    const { reportCrash } = await import("@/lib/crash-report");
    await reportCrash({
      source: "server",
      message: err.message,
      stack: err.stack,
      route: request.path,
      digest: (err as { digest?: string }).digest,
    });
  }
}
