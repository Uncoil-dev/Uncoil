import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { apiKeyProjectCache, cachedProjectForKey } from "@/lib/ingest-cache";
import { consumeRateLimit } from "@/lib/redis-cache";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";

/** Looks a key hash up through the shared per-process cache, so every key-authenticated route sees the same project data as ingest. */
export function lookupProjectByKeyHash(apiKeyHash: string) {
  return cachedProjectForKey(apiKeyProjectCache, apiKeyHash, () => getConvexClient().query(api.projects.getProjectByApiKey, { apiKeyHash }));
}

/** Read requests allowed per API key per minute on the public v1 API. */
export const V1_RATE_LIMIT_PER_MINUTE = 120;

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
  if (!project) return unauthorized;

  // Read-only API: if the limiter store is unreachable, serve the request rather than fail it.
  const quota = await consumeRateLimit(`v1:${project._id}`, 1, V1_RATE_LIMIT_PER_MINUTE, 60).catch(() => null);
  if (quota && !quota.allowed) {
    return {
      error: Response.json(
        { error: `Rate limit exceeded. Wait ${quota.retryAfterSeconds} seconds before retrying.`, code: "rate_limit_exceeded", retryAfterSeconds: quota.retryAfterSeconds },
        {
          status: 429,
          headers: {
            "Retry-After": String(quota.retryAfterSeconds),
            "X-RateLimit-Limit": String(V1_RATE_LIMIT_PER_MINUTE),
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": String(quota.retryAfterSeconds),
          },
        },
      ),
    };
  }
  return { projectId: String(project._id), projectName: project.name, redactionRules: project.redactionEnabled === false ? undefined : project.redactionRules };
}
