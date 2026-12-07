import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { apiKeyProjectCache, cachedProjectForKey } from "@/lib/ingest-cache";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";

/** Looks a key hash up through the shared per-process cache, so every key-authenticated route sees the same project data as ingest. */
export function lookupProjectByKeyHash(apiKeyHash: string) {
  return cachedProjectForKey(apiKeyProjectCache, apiKeyHash, () => getConvexClient().query(api.projects.getProjectByApiKey, { apiKeyHash }));
}

/** Resolves the project a Bearer API key belongs to. Returns an error response instead when the key is missing, invalid or paused. */
export async function projectForApiKeyRequest(request: Request): Promise<{ projectId: string; projectName: string; redactionRules?: string[] } | { error: Response }> {
  const header = request.headers.get("authorization");
  const unauthorized = { error: Response.json({ error: "Invalid API key" }, { status: 401 }) };
  if (!header?.startsWith("Bearer ")) return unauthorized;
  const apiKey = header.slice(7).trim();
  if (!isUncoilApiKey(apiKey)) return unauthorized;
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return { error: wrongRegion };

  const project = await lookupProjectByKeyHash(hashApiKey(apiKey));
  return project ? { projectId: String(project._id), projectName: project.name, redactionRules: project.redactionEnabled === false ? undefined : project.redactionRules } : unauthorized;
}
