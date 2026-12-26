import { TRACE_STORE_LOCATION } from "./data-locations.ts";
import { isUncoilAddress } from "./self-hosted.ts";

export type UncoilRegionId = "eu" | "us";

export type UncoilRegion = {
  id: UncoilRegionId;
  name: string;
  shortName: string;
  flag: string;
  origin: string;
  hostname: string;
  /** Where the region stores traces. Account data can sit elsewhere (see data-locations.ts). */
  location: string;
  /** Where the region's servers are, in degrees. */
  lat: number;
  lon: number;
  /**
   * Whether this region is offered to customers. The US deployment exists but must not
   * take production traffic until every US stateful provider has a verified US location,
   * so it stays dormant: routable and defined, but never listed in public surfaces.
   */
  available: boolean;
};

export const DEFAULT_UNCOIL_REGION: UncoilRegionId = "eu";
export const UNCOIL_REGION_COOKIE = "uncoil_region";

export const UNCOIL_REGIONS: Record<UncoilRegionId, UncoilRegion> = {
  eu: {
    id: "eu",
    name: "Europe",
    shortName: "EU",
    flag: "🇪🇺",
    origin: "https://eu.cloud.uncoil.dev",
    hostname: "eu.cloud.uncoil.dev",
    location: TRACE_STORE_LOCATION ?? "the EU",
    lat: 48.97,
    lon: 8.18,
    available: true,
  },
  us: {
    id: "us",
    name: "United States",
    shortName: "US",
    flag: "🇺🇸",
    origin: "https://us.cloud.uncoil.dev",
    hostname: "us.cloud.uncoil.dev",
    location: "Virginia",
    lat: 38.9,
    lon: -77.4,
    available: false,
  },
};

/**
 * Regions offered to customers. Use this for every public-facing surface — the region
 * selector, docs, status board, onboarding — rather than iterating UNCOIL_REGIONS
 * directly, so a dormant region can never be advertised by accident.
 */
export function getAvailableRegions(): UncoilRegion[] {
  return Object.values(UNCOIL_REGIONS).filter((region) => region.available);
}

export function isRegionAvailable(id: UncoilRegionId): boolean {
  return UNCOIL_REGIONS[id].available;
}

export function parseUncoilRegion(value: string | null | undefined): UncoilRegionId | null {
  const normalized = value?.trim().toLowerCase();
  return normalized === "eu" || normalized === "us" ? normalized : null;
}

export function getDeploymentRegion(): UncoilRegionId {
  return (
    parseUncoilRegion((process.env.NEXT_PUBLIC_UNCOIL_REGION ?? process.env.NEXT_PUBLIC_TRACIFY_REGION)) ??
    parseUncoilRegion((process.env.UNCOIL_REGION ?? process.env.TRACIFY_REGION)) ??
    DEFAULT_UNCOIL_REGION
  );
}

export function getUncoilRegion(id: UncoilRegionId = getDeploymentRegion()) {
  const own = ownOrigin();
  return own ? { ...UNCOIL_REGIONS[id], origin: own, hostname: new URL(own).host } : UNCOIL_REGIONS[id];
}

/** The app's own address when this is a self-hosted copy, so setup steps send traces there and not to Uncoil's cloud. Null on the cloud. */
export function ownOrigin(): string | null {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  return isUncoilAddress(site) === false ? new URL(site!).origin : null;
}

export function getRegionForHostname(hostname: string | null | undefined): UncoilRegionId | null {
  // A trailing dot marks a fully qualified name and names the same host.
  const normalized = hostname?.split(":")[0].toLowerCase().replace(/\.$/, "");
  if (!normalized) return null;
  if (normalized === "eu.cloud.uncoil.dev") return "eu";
  return (Object.values(UNCOIL_REGIONS).find((region) => region.hostname === normalized)?.id ?? null);
}

export function getRegionalApiKeyPrefix(region: UncoilRegionId = getDeploymentRegion()) {
  return `uncoil_sk_live_${region}_`;
}

export function getApiKeyRegion(apiKey: string): UncoilRegionId | null {
  if (apiKey.startsWith(getRegionalApiKeyPrefix("eu"))) return "eu";
  if (apiKey.startsWith(getRegionalApiKeyPrefix("us"))) return "us";
  // Keys issued before regional cloud are assigned to the original EU deployment.
  if (apiKey.startsWith("uncoil_sk_live_")) return "eu";
  // Keys issued under the previous product name stay valid.
  if (apiKey.startsWith("tracify_sk_live_us_")) return "us";
  if (apiKey.startsWith("tracify_sk_live_")) return "eu";
  return null;
}

export function getWrongRegion(apiKey: string, deploymentRegion = getDeploymentRegion()) {
  const keyRegion = getApiKeyRegion(apiKey);
  return keyRegion && keyRegion !== deploymentRegion ? UNCOIL_REGIONS[keyRegion] : null;
}

export type RegionProbeState = "operational" | "degraded" | "unavailable";

/**
 * Maps a regional health response to a status-board state. A region that answers with its own
 * id but reports `ok: false` (HTTP 503 with a dependency failing) is degraded, not unreachable;
 * a response that is not a health report for this region counts as unavailable.
 */
export function classifyRegionProbe(regionId: UncoilRegionId, httpOk: boolean, body: unknown): RegionProbeState {
  if (typeof body !== "object" || body === null) return "unavailable";
  const { ok, region } = body as { ok?: unknown; region?: unknown };
  if (region !== regionId) return "unavailable";
  if (ok === true) return httpOk ? "operational" : "degraded";
  return ok === false ? "degraded" : "unavailable";
}

/** One sentence naming where a new API key works: the region it is bound to, or the address of a self-hosted copy. */
export function getRegionKeyNote(region: UncoilRegion = getUncoilRegion()) {
  if (ownOrigin()) return `Your key works only on ${region.hostname}.`;
  return `Your key is bound to Uncoil ${region.name}. Traces are stored in ${region.location}.`;
}

/** Stat-strip entries for the status page, derived from the regions the board actually probes. */
export function getStatusRegionSummary(): [[string, string], [string, string]] {
  const regions = getAvailableRegions();
  return [
    [String(regions.length), regions.length === 1 ? "Regional probe, live" : "Regional probes, live"],
    [regions.map((region) => region.shortName).join(" + "), regions.length === 1 ? "Only region available" : "Regions available"],
  ];
}
