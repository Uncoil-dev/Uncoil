import { type NextRequest, NextResponse } from "next/server";

import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { lookupProjectByKeyHash, pausedKeyResponse } from "@/lib/api-key-auth";
import { overLimit, requestIp } from "@/lib/cli-login";
import { reportHandledError } from "@/lib/crash-report";
import { newestAgentRun, newestOtherRun } from "@/lib/newest-agent-run";
import { scopeAllows } from "../../../../../../convex/apiKeyAccess.ts";

export const dynamic = "force-dynamic";

/** Ids are URL-encoded and separated by commas. */
function runIdsFrom(header: string | null) {
  return (header ?? "").split(",", 50).filter(Boolean).flatMap((id) => {
    try { return [decodeURIComponent(id).slice(0, 200)]; } catch { return []; }
  });
}

/**
 * Tells the SDK which project a key belongs to, so `doctor` can say where traces will land and when the key last sent data.
 * With `?agentRun=1` it adds the newest run from the caller's own agent, which is what proves a setup works. The caller says
 * which agent that is with the `X-Uncoil-Runs` header (ids of runs it made, up to 50, kept out of the address because addresses
 * are logged) or `agent` (the name of its runs). When it has no run,
 * `agentRun` is null and `otherRun` names the newest run of any agent. Both are left out when they cannot be read, so the
 * caller never takes an error for a missing run.
 */
export async function GET(request: NextRequest) {
  const header = request.headers.get("authorization");
  const apiKey = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!isUncoilApiKey(apiKey)) return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return wrongRegion;
  if (await overLimit(`sdk-whoami:${requestIp(request)}`, 30, 60)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const apiKeyHash = hashApiKey(apiKey);
  const project = await lookupProjectByKeyHash(apiKeyHash);
  if (!project) return (await pausedKeyResponse(apiKeyHash)) ?? NextResponse.json({ error: "Invalid API key" }, { status: 401 });
  const body = { projectId: String(project._id), projectName: project.name, planTier: project.planTier, lastUsedAt: project.apiKeyLastUsedAt ?? null };
  const headers = { "Cache-Control": "no-store" };
  const params = new URL(request.url).searchParams;
  if (params.get("agentRun") !== "1") return NextResponse.json(body, { headers });
  try {
    const projectId = String(project._id);
    const run = await newestAgentRun(projectId, { runIds: runIdsFrom(request.headers.get("x-uncoil-runs")), name: params.get("agent")?.slice(0, 200) });
    const other = run ? null : await newestOtherRun(projectId);
    // A send-only key may learn that a run arrived, but not what the run is called.
    const hidden = scopeAllows(project.apiKeyScope, "read") ? {} : { name: "" };
    return NextResponse.json({ ...body, agentRun: run && { ...run, ...hidden }, otherRun: other && { ...other, ...hidden } }, { headers });
  } catch (error) {
    await reportHandledError("GET /api/sdk/whoami", error);
    return NextResponse.json(body, { headers });
  }
}
