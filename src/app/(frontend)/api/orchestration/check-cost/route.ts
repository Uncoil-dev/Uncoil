import { type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { lookupProjectByKeyHash } from "@/lib/api-key-auth";
import { getConvexClient } from "@/lib/convex";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";

// Run and end-user ids become part of a counter key, so they are bounded.
const MAX_RUN_ID_LENGTH = 200;
const MAX_END_USER_ID_LENGTH = 200;

// Counters are sums of floats: ten $0.10 calls add up to 0.9999999999999999, which has to count as $1.
const ROUNDING_USD = 1e-9;

// Waits before each retry of a record that lost a write race. The SDK gives up after 5 seconds, so retries stop before that.
const CONFLICT_WAITS_MS = [100, 200, 400, 800];
const CONFLICT_BUDGET_MS = 4_000;

/**
 * Runs a counter write again when Convex refused it because another call changed the same row. Nothing was stored in
 * that case, so a retry cannot count twice. Any other error may hide a stored write, so it is thrown at once.
 */
async function retryOnConflict(write: () => Promise<unknown>) {
  const deadline = Date.now() + CONFLICT_BUDGET_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      return await write();
    } catch (error) {
      const conflict = String(error).includes("OptimisticConcurrencyControlFailure");
      const wait = Math.random() * (CONFLICT_WAITS_MS[attempt] ?? 0);
      if (!conflict || attempt >= CONFLICT_WAITS_MS.length || Date.now() + wait >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

const CAP_NAMES = ["maxCostPerUserPerDay", "maxCostPerRun", "maxCostPerDay"] as const;

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }

  const apiKey = authHeader.slice(7).trim();
  if (!isUncoilApiKey(apiKey)) {
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return wrongRegion;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 422 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Request body must be a JSON object" }, { status: 422 });
  }

  const { runId, incrementUsd, endUserId, phase } = body as { runId?: string; incrementUsd?: number; endUserId?: unknown; phase?: unknown };

  if (typeof runId !== "string" || !runId || runId.length > MAX_RUN_ID_LENGTH) {
    return Response.json({ error: "runId is required" }, { status: 422 });
  }
  if (typeof incrementUsd !== "number" || !Number.isFinite(incrementUsd) || incrementUsd < 0) {
    return Response.json({ error: "incrementUsd must be a non-negative number" }, { status: 422 });
  }
  if (
    endUserId !== undefined &&
    (typeof endUserId !== "string" || !endUserId || endUserId.length > MAX_END_USER_ID_LENGTH)
  ) {
    return Response.json({ error: "endUserId must be a non-empty string of at most 200 characters" }, { status: 422 });
  }
  if (phase !== undefined && phase !== "check" && phase !== "record") {
    return Response.json({ error: 'phase must be "check" or "record"' }, { status: 422 });
  }
  const sentCaps = body as Partial<Record<(typeof CAP_NAMES)[number], unknown>>;
  const badCap = CAP_NAMES.find((name) => sentCaps[name] !== undefined && !(typeof sentCaps[name] === "number" && sentCaps[name] >= 0));
  if (phase === "check" && badCap) {
    return Response.json({ error: `${badCap} must be a non-negative number` }, { status: 422 });
  }

  const convex = getConvexClient();
  const apiKeyHash = hashApiKey(apiKey);
  const project = await lookupProjectByKeyHash(apiKeyHash);

  if (!project) {
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }

  const projectDocId = project._id as Id<"projects">;

  const today = new Date().toISOString().slice(0, 10);
  const serverSecret = process.env.EVALUATION_INTERNAL_SECRET ?? "";
  const periods = {
    maxCostPerUserPerDay: endUserId === undefined ? undefined : `user:${endUserId}:day:${today}`,
    maxCostPerRun: `run:${runId}`,
    maxCostPerDay: `day:${today}`,
  };

  // SDKs from 0.9.0 on say which half of a call this is: "check" before it (reads only) and "record" after it. A record is
  // counted for the run, the day and the user even when no cap covers them, because another caller may have one.
  // Without a phase, the older check-and-add below applies.
  if (phase === "record") {
    await retryOnConflict(() => convex.mutation(api.costCounters.recordCost, {
      serverSecret,
      projectId: projectDocId,
      periods: Object.values(periods).filter((period) => period !== undefined),
      costUsd: incrementUsd,
    }));
    return Response.json({ allowed: true });
  }

  const policy = await convex.query(api.projects.getRuntimePolicyByApiKey, { apiKeyHash });

  if (phase === "check") {
    // The lower of the project's cap and the cap in the caller's code applies.
    const caps = CAP_NAMES.flatMap((reason) => {
      const period = periods[reason];
      const limits = [policy?.[reason], sentCaps[reason]].filter((limit) => typeof limit === "number");
      return period !== undefined && limits.length > 0 ? [{ reason, period, ceiling: Math.min(...limits) }] : [];
    });
    const costs = await Promise.all(
      caps.map(({ period }) => convex.query(api.costCounters.getCostCounter, { serverSecret, projectId: projectDocId, period })),
    );
    const reached = caps.findIndex(({ ceiling }, i) => costs[i] >= ceiling - ROUNDING_USD);
    if (reached === -1) return Response.json({ allowed: true });
    const { reason, ceiling } = caps[reached];
    return Response.json({ allowed: false, reason, currentCost: costs[reached], ceiling });
  }

  if (!policy) {
    // No policy configured — allow everything
    return Response.json({ allowed: true, reason: "no_policy" });
  }

  // Check the per-end-user daily ceiling first, so a capped user's refused calls never add to the
  // run or project-day counters. The counter lives in Convex, so it holds across servers.
  if (typeof endUserId === "string" && policy.maxCostPerUserPerDay !== undefined && policy.maxCostPerUserPerDay !== null) {
    const result = await convex.mutation(api.costCounters.checkAndIncrementCost, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: projectDocId,
      period: `user:${endUserId}:day:${today}`,
      incrementUsd,
      maxCost: policy.maxCostPerUserPerDay,
    });

    if (!result.allowed) {
      return Response.json({
        allowed: false,
        reason: "maxCostPerUserPerDay",
        currentCost: result.currentCost,
        ceiling: policy.maxCostPerUserPerDay,
      });
    }
  }

  // Check per-run ceiling
  if (policy.maxCostPerRun !== undefined && policy.maxCostPerRun !== null) {
    const runPeriod = `run:${runId}`;
    const result = await convex.mutation(api.costCounters.checkAndIncrementCost, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: projectDocId,
      period: runPeriod,
      incrementUsd,
      maxCost: policy.maxCostPerRun,
    });

    if (!result.allowed) {
      return Response.json({
        allowed: false,
        reason: "maxCostPerRun",
        currentCost: result.currentCost,
        ceiling: policy.maxCostPerRun,
      });
    }
  }

  // Check per-day ceiling
  if (policy.maxCostPerDay !== undefined && policy.maxCostPerDay !== null) {
    const dayPeriod = `day:${today}`;
    const result = await convex.mutation(api.costCounters.checkAndIncrementCost, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: projectDocId,
      period: dayPeriod,
      incrementUsd,
      maxCost: policy.maxCostPerDay,
    });

    if (!result.allowed) {
      return Response.json({
        allowed: false,
        reason: "maxCostPerDay",
        currentCost: result.currentCost,
        ceiling: policy.maxCostPerDay,
      });
    }
  }

  return Response.json({ allowed: true });
}
