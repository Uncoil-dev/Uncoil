import { getDeploymentRegion, getUncoilRegion } from "@/lib/regions";
import { after } from "next/server";
import { readJobHealth } from "@/lib/job-health";
import { alertStalledJobs } from "@/lib/job-stall-alert";
import { checkRedisHealth } from "@/lib/redis-cache";
import { checkTinybirdHealth } from "@/lib/tinybird";

export const dynamic = "force-dynamic";

type DependencyState = { ok: boolean; latencyMs: number };

// A dependency that ignores its own timeout must not keep the whole response waiting: the browser
// probe on the status page gives up after 5 seconds and would show the region as not responding.
const CHECK_DEADLINE_MS = 4_500;
const JOB_READ_DEADLINE_MS = 400;

async function check(name: "convex" | "tinybird" | "redis", task: () => Promise<void>): Promise<[string, DependencyState]> {
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      task(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${name} health check timed out`)), CHECK_DEADLINE_MS); }),
    ]);
    return [name, { ok: true, latencyMs: Date.now() - startedAt }];
  } catch {
    return [name, { ok: false, latencyMs: Date.now() - startedAt }];
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  const region = getUncoilRegion(getDeploymentRegion());
  const convexSiteUrl = process.env.NEXT_PUBLIC_CONVEX_SITE_URL;
  const dependencyEntries = await Promise.all([
    check("convex", async () => {
      if (!convexSiteUrl) throw new Error("NEXT_PUBLIC_CONVEX_SITE_URL is not set");
      const response = await fetch(`${convexSiteUrl}/health`, { cache: "no-store", signal: AbortSignal.timeout(4_000) });
      const body = await response.json() as { ok?: boolean; region?: string };
      if (!response.ok || body.ok !== true || body.region !== region.id) throw new Error("Convex health mismatch");
    }),
    check("tinybird", checkTinybirdHealth),
    check("redis", checkRedisHealth),
  ]);
  const dependencies = Object.fromEntries(dependencyEntries) as Record<"convex" | "tinybird" | "redis", DependencyState>;
  const eventPipelineConfigured = Boolean(process.env.INNGEST_EVENT_KEY?.trim());
  // Scheduled jobs record each finished run in Redis, so without Redis their state is unknown.
  // Redis just answered, but a read that hangs now must not push the response past the status page's limit.
  const jobs = dependencies.redis.ok
    ? await Promise.race([readJobHealth(), new Promise<null>((resolve) => setTimeout(() => resolve(null), JOB_READ_DEADLINE_MS))])
    : null;
  // Mail the owner after the response is sent; at most once per window, see alertStalledJobs.
  if (jobs && !jobs.ok) after(() => alertStalledJobs(jobs));
  const backgroundJobs = {
    ok: eventPipelineConfigured && jobs?.ok === true,
    mode: "live",
    configured: eventPipelineConfigured,
    stalled: jobs?.stalled ?? null,
    lastRunAgeS: jobs?.lastRunAgeS ?? null,
  };
  // A stalled job is reported under `inngest` but does not mark the region down: the app and ingest still serve.
  const ok = Object.values(dependencies).every((dependency) => dependency.ok) && eventPipelineConfigured;
  return Response.json(
    {
      ok,
      service: "uncoil-cloud",
      region: region.id,
      hostname: region.hostname,
      dependencies: {
        ...dependencies,
        inngest: backgroundJobs,
      },
      checkedAt: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "https://www.uncoil.dev" } },
  );
}
