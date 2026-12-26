import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { hashApiKey } from "@/lib/api-keys";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { privateJson } from "@/lib/private-json";
import { reportHandledError } from "@/lib/crash-report";
import { fixCheckFor } from "@/lib/fix-check";
import { fingerprintOfFailure, summarizeFailure } from "@/lib/run-failure";
import { getSpansForRun } from "@/lib/tinybird";
import { consumeRateLimit } from "@/lib/redis-cache";

const CHECKS_PER_MINUTE = 30;
const MAX_FIELD = 200;

async function withinLimit(projectId: string) {
  try {
    return (await consumeRateLimit(`v1-fix-check:${projectId}`, 1, CHECKS_PER_MINUTE, 60)).allowed;
  } catch {
    return process.env.NODE_ENV !== "production";
  }
}

const fail = (status: number, error: string) => privateJson({ error }, { status });

/** When the newest fix note for a run's failure was saved, or null. Uses the same redaction as saving, so the fingerprints agree. */
async function latestFixAt(request: Request, projectId: string, runId: string, rules?: string[]) {
  const failure = summarizeFailure(await getSpansForRun(runId, projectId), rules);
  if (!failure) return null;
  const notes = await getConvexClient().query(api.fixes.listByFingerprint, { apiKeyHash: hashApiKey(request.headers.get("authorization")!.slice(7).trim()), fingerprint: fingerprintOfFailure(failure) });
  return notes?.[0]?.createdAt ?? null;
}

/**
 * Did a fix work? Compares how many runs failed the same way as a failed run (or an error group) since a time,
 * a release, or the newest saved fix note, against the same stretch before it, or the last 30 days when that stretch has few runs.
 */
export async function GET(request: Request) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;
  const params = new URL(request.url).searchParams;
  const runId = params.get("runId")?.trim() || undefined;
  const group = params.get("group")?.trim() || undefined;
  const since = params.get("since")?.trim() || undefined;
  if ((!runId && !group) || [runId, group, since].some((value) => value && value.length > MAX_FIELD)) {
    return fail(400, "Invalid query. Send runId (a failed run) or group (an error group id), and optionally since: 2h, 7d, a date, or a release name.");
  }
  if (!(await withinLimit(auth.projectId))) return privateJson({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: { "Retry-After": "60" } });

  try {
    const result = await fixCheckFor(auth.projectId, { runId, group, since }, (id) => latestFixAt(request, auth.projectId, id, auth.redactionRules));
    return "error" in result ? fail(result.status, result.error) : privateJson(result);
  } catch (error) {
    await reportHandledError("GET /api/v1/fixes/check", error);
    return fail(503, "Run data is temporarily unavailable. Try again in a moment.");
  }
}
