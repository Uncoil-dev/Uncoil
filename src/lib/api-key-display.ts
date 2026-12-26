import type { ApiKeyScope } from "../../convex/apiKeyAccess";

interface StoredKeyParts {
  apiKeyPrefix?: string | null;
  apiKeyLast4?: string | null;
}

/** Masked ingest key for display; projects without stored key parts get a plain label instead of "undefined". */
export function maskApiKey({ apiKeyPrefix, apiKeyLast4 }: StoredKeyParts) {
  if (!apiKeyPrefix || !apiKeyLast4) return "No key issued";
  return `${apiKeyPrefix}************${apiKeyLast4}`;
}

export const SCOPE_LABEL: Record<ApiKeyScope, string> = { full: "Full access", ingest: "Send data only", read: "Read only" };

/** How the key's expiry reads on the page: never, a date ahead, or expired. */
export function expiryText(expiresAt: number | null | undefined, now = Date.now()) {
  if (!expiresAt) return "Never";
  const date = new Date(expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return expiresAt <= now ? `Expired ${date}` : date;
}
