import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { apiKeyProjectCache, cachedProjectForKey, pausedKeyCache } from "@/lib/ingest-cache";
import { consumeRateLimit } from "@/lib/redis-cache";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { apiKeyExpired, scopeAllows, type ApiKeyAction, type ApiKeyScope } from "../../convex/apiKeyAccess.ts";

function cachedKeyProject(apiKeyHash: string) {
  return cachedProjectForKey(apiKeyProjectCache, apiKeyHash, () => getConvexClient().query(api.projects.getProjectByApiKey, { apiKeyHash }));
}

/**
 * Looks a key hash up through the shared per-process cache, so every key-authenticated route sees the same project data as ingest.
 * A key that expired after it was cached (or after Convex cached the query) resolves to null.
 */
export async function lookupProjectByKeyHash(apiKeyHash: string) {
  const project = await cachedKeyProject(apiKeyHash);
  return project && !apiKeyExpired(project, Date.now()) ? project : null;
}

/**
 * The answer for a key that was paused for sending too much, or null when the key is not paused. Ask only after the key matched no
 * active project. The pause is remembered for a short time, so a client that keeps calling with the key costs no database reads.
 */
export async function pausedKeyResponse(apiKeyHash: string): Promise<Response | null> {
  if (!pausedKeyCache.get(apiKeyHash)) {
    const paused = await getConvexClient().query(api.projects.isApiKeyPaused, { apiKeyHash }).catch(() => false);
    if (paused !== true) return null;
    pausedKeyCache.set(apiKeyHash, true);
  }
  return Response.json({ error: "This API key is paused: it kept sending far more than the Free plan allows. Turn it back on, or make a new key, on the API keys page.", code: "key_paused" }, { status: 403 });
}

/**
 * The answer when Uncoil itself cannot look a key up or check its limits. Senders try again after a 503, while the SDKs and
 * OpenTelemetry exporters take a 500 as final and drop the data.
 */
export function tryAgainResponse(error: string) {
  return Response.json({ error, code: "temporarily_unavailable" }, { status: 503, headers: { "Retry-After": "5" } });
}

const ACTION_WORDS: Record<ApiKeyAction, string> = { send: "send data", read: "read data", runtime: "make SDK calls", manage: "change project settings" };

/**
 * The error response for a key whose expiry or scope rules out the request, or null when it may go on.
 * Keys are cached for a short time, so expiry is checked here as well as in Convex.
 */
export function keyAccessError(key: { apiKeyScope?: ApiKeyScope; apiKeyExpiresAt?: number | null }, action: ApiKeyAction): Response | null {
  if (apiKeyExpired(key, Date.now())) {
    return Response.json({ error: "This API key has expired. Create a new key on the API keys page.", code: "key_expired" }, { status: 401 });
  }
  if (!scopeAllows(key.apiKeyScope, action)) {
    const kind = key.apiKeyScope === "read" ? "read-only" : "send-only";
    return Response.json({ error: `This API key is ${kind} and cannot ${ACTION_WORDS[action]}. Use a full-access key.`, code: "key_scope" }, { status: 403 });
  }
  return null;
}

/** Read requests allowed per API key per minute on the public v1 API. */
export const V1_RATE_LIMIT_PER_MINUTE = 120;

/** Resolves the project a Bearer API key belongs to. Returns an error response instead when the key is missing, invalid, paused, expired or not allowed the action. */
export async function projectForApiKeyRequest(request: Request, action: ApiKeyAction = "read"): Promise<{ projectId: string; projectName: string; redactionRules?: string[] } | { error: Response }> {
  const header = request.headers.get("authorization");
  const unauthorized = { error: Response.json({ error: "Invalid API key" }, { status: 401 }) };
  if (!header?.startsWith("Bearer ")) return unauthorized;
  const apiKey = header.slice(7).trim();
  if (!isUncoilApiKey(apiKey)) return unauthorized;
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return { error: wrongRegion };

  const apiKeyHash = hashApiKey(apiKey);
  const project = await cachedKeyProject(apiKeyHash);
  if (!project) {
    const paused = await pausedKeyResponse(apiKeyHash);
    return paused ? { error: paused } : unauthorized;
  }
  const denied = keyAccessError(project, action);
  if (denied) return { error: denied };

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
