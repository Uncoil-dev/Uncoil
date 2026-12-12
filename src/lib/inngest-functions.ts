import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { getProjectLlm } from "@/lib/project-llm";

const noConnectionCache = new Map<string, number>();
import { inngest } from "@/lib/inngest";
import { noEvaluatorsCache } from "@/lib/ingest-cache";
import { recordRunSummary, recordSessionSummary, storeSpanRow, type SpanEvent } from "@/lib/span-pipeline";
import { getUncoilRegion } from "@/lib/regions";
import { runRetention } from "@/lib/retention-job";
import { sendTransactionalEmail } from "@/lib/transactional-email";
import { renderNoTraceEmail, renderNoTraceFollowUpEmail } from "@/lib/email-templates";
import { convexSiteUrl } from "./convex-site-url.ts";

type EvaluationAlert = { projectId: string; runId: string; type: string; message: string; triggeredAt: string };

/**
 * Milestone 2 activation pipeline:
 * write the span to Tinybird, then update Convex so onboarding can react.
 */
export const processSpan = inngest.createFunction(
  {
    id: "process-span",
    name: "Process ingested span",
    retries: 3,
    // At most 5 spans per project run at once: one noisy project cannot use up the shared run slots, and 5 is the plan limit Inngest accepts when syncing.
    concurrency: { limit: 5, key: "event.data.projectDocId" },
    triggers: [{ event: "uncoil/span.received" }],
  },
  async ({ event, step }) => {
    const span = event.data;

    // /api/ingest stores spans itself before acknowledging them; only older queued events still need storing here.
    if (!span.persisted) {
      // Separate steps: a retry after a Convex failure must not write the ClickHouse row again or add the span's cost to the run twice.
      await step.run("store-span-row", async () => {
        await storeSpanRow(span as SpanEvent);
      });
      const run = await step.run("record-run-summary", async () => recordRunSummary(span as SpanEvent));
      await step.run("record-session-summary", async () => {
        await recordSessionSummary(span as SpanEvent, run.created);
      });
    }

    const evaluation = await step.run("online-evaluation", async () => {
      const convexSite = convexSiteUrl();
      const evaluationSecret = process.env.EVALUATION_INTERNAL_SECRET;
      if (!convexSite || !evaluationSecret || !span.spanId) return { skipped: true };
      // Projects with no online evaluators are remembered for a minute, so most spans never call Convex here.
      if (noEvaluatorsCache.get(span.projectDocId)) return { skipped: true, reason: "no-evaluators" };
      let alerts: EvaluationAlert[] = [];
      try {
        // A project's own model connection grades on its own key, so it is not held to the Free daily AI check limit.
        // Projects without a connection are remembered for a minute, so most spans skip the lookup.
        const noConnectionUntil = noConnectionCache.get(span.projectDocId) ?? 0;
        const own = noConnectionUntil > Date.now() ? null : await getProjectLlm(getConvexClient(), span.projectDocId, true);
        if (!own) noConnectionCache.set(span.projectDocId, Math.max(noConnectionUntil, Date.now() + 60_000));
        const response = await fetch(`${convexSite}/evaluation/online`, {
          method: "POST",
          // A stalled evaluation call must not hold the span's background run open until the platform kills it.
          signal: AbortSignal.timeout(10_000),
          headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": evaluationSecret },
          body: JSON.stringify({
            projectId: span.projectDocId,
            traceId: span.runId,
            spanId: span.spanId,
            spanType: span.spanType,
            input: span.input ?? "",
            output: span.output ?? "",
            modelId: span.modelId ?? "",
            metadata: JSON.stringify(span.metadata ?? {}),
            judge: own ? { apiKey: own.apiKey, baseUrl: own.baseUrl, model: own.model, provider: own.provider } : undefined,
          }),
        });
        if (!response.ok) {
          console.error("Online evaluation failed", { runId: span.runId, spanId: span.spanId, status: response.status });
          // Server errors are transient: fail the step so Inngest retries it. Client errors will not improve on retry.
          if (response.status >= 500) throw new Error(`Online evaluation returned ${response.status}`);
        }
        if (response.ok) {
          const body = await response.json().catch(() => null) as { noEvaluators?: boolean; results?: Array<{ resultId?: string; evaluatorId?: string; scoreName?: string; value?: number | boolean | string; status?: string }>; alerts?: EvaluationAlert[] } | null;
          if (body?.noEvaluators) noEvaluatorsCache.set(span.projectDocId, true);
          alerts = body?.alerts ?? [];
          const tinybird = await import("@/lib/tinybird");
          for (const result of body?.results ?? []) {
            if (!result.resultId || !result.evaluatorId || !result.scoreName || result.value === undefined) continue;
            const dataType = typeof result.value === "number" ? "numeric" : typeof result.value === "boolean" ? "boolean" : "categorical";
            await tinybird.ingestEvaluationScore({ scoreId: result.resultId, projectId: span.projectDocId, traceId: span.runId, evaluatorId: result.evaluatorId, scoreName: result.scoreName, dataType, valueNumeric: typeof result.value === "number" ? result.value : 0, valueBoolean: typeof result.value === "boolean" ? result.value : false, valueCategorical: typeof result.value === "string" ? result.value : "", status: result.status ?? "passed", modelId: span.modelId ?? "", environment: span.environment ?? "", createdAt: new Date().toISOString() }).catch((error) => console.error("Evaluation score was not stored", { runId: span.runId, spanId: span.spanId, evaluatorId: result.evaluatorId, error }));
          }
        }
        return { skipped: false, status: response.status, alerts };
      } catch (error) {
        console.error("Online evaluation failed", { runId: span.runId, spanId: span.spanId, error });
        // Timeouts, network errors and 5xx responses are rethrown so the step retries instead of dropping the evaluation.
        throw error;
      }
    });

    // Sending is its own step: if it fails, Inngest retries only the send and does not repeat the evaluation call.
    const evaluationAlerts = "alerts" in evaluation ? evaluation.alerts ?? [] : [];
    if (evaluationAlerts.length > 0) {
      await step.run("send-evaluation-alerts", async () => {
        for (const alert of evaluationAlerts) await inngest.send({ name: "uncoil/alert.triggered", data: alert });
      });
    }

    await step.run("check-thresholds", async () => {
      // The per-run cost limit used to be checked here with two Convex reads per span. Those reads ran
      // without a signed-in user, so they always came back empty and never raised anything; cost limits
      // are checked by the budgets schedule instead.
      if (span.spanType === "error") {
        await inngest.send({
          name: "uncoil/alert.triggered",
          data: {
            projectId: span.projectDocId,
            runId: span.runId,
            type: "run_failed",
            message: `Run ${span.runId} encountered an error span.`,
            triggeredAt: new Date().toISOString(),
            failingStep: span.toolName || undefined,
          },
        });
      }
    });

    return { ok: true, spanId: span.spanId };
  },
);

export const onboardingReminder = inngest.createFunction(
  { id: "onboarding-reminder", name: "Send onboarding reminder", retries: 3, triggers: [{ event: "uncoil/onboarding.reminder" }] },
  async ({ event, step }) => {
    // The job has no signed-in user, so it checks for a trace with the shared job secret. Without it, it cannot tell, so it sends nothing.
    const jobSecret = process.env.UNCOIL_RETENTION_SECRET ?? process.env.TRACIFY_RETENTION_SECRET;
    if (!jobSecret) return { skipped: true, reason: "UNCOIL_RETENTION_SECRET is not set" };
    const projectId = event.data.projectId as Id<"projects">;
    await step.sleep("wait-one-day", "1d");
    const activated = await step.run("check-activation", async () => getConvexClient().query(api.agentRuns.jobHasFirstRun, { jobSecret, projectId }));
    if (activated) return { skipped: true, reason: "activated" };
    const origin = getUncoilRegion().origin;
    const email = renderNoTraceEmail({ name: event.data.name, projectName: event.data.projectName, projectId: event.data.projectId, origin });
    await step.run("send-reminder", async () => sendTransactionalEmail({ to: event.data.email, ...email, idempotencyKey: `onboarding-reminder-${event.data.projectId}` }));
    // Day three: one shorter follow-up from the founder, only if there is still no trace.
    await step.sleep("wait-two-more-days", "2d");
    const activatedLater = await step.run("check-activation-again", async () => getConvexClient().query(api.agentRuns.jobHasFirstRun, { jobSecret, projectId }));
    if (activatedLater) return { skipped: false, followUp: false };
    const followUp = renderNoTraceFollowUpEmail({ name: event.data.name, projectId: event.data.projectId, origin });
    await step.run("send-follow-up", async () => sendTransactionalEmail({ to: event.data.email, ...followUp, idempotencyKey: `onboarding-follow-up-${event.data.projectId}` }));
    return { skipped: false, followUp: true };
  },
);

export const processAlert = inngest.createFunction(
  {
    id: "process-alert",
    name: "Process alert",
    triggers: [{ event: "uncoil/alert.triggered" }],
  },
  async ({ event, step }) => {
    const alert = event.data;

    const logged = await step.run("log-to-convex", async () => {
      const convex = getConvexClient();
      return await convex.mutation(api.alerts.createFromServer, {
        serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
        projectId: alert.projectId as Id<"projects">,
        runId: alert.runId,
        type: alert.type,
        message: alert.message,
        triggeredAt: alert.triggeredAt,
        failingStep: typeof alert.failingStep === "string" ? alert.failingStep : undefined,
      });
    });

    // alerts.createFromServer posts a new alert to the project's Discord, Slack and Teams channels (a failed run after a 90-second retry wait); a repeat for the same run posts nothing.
    return { ok: true, duplicate: !logged.created };
  },
);

/** Every day at 03:17 UTC: delete data older than each plan keeps (7 / 30 / 90 days). Needs UNCOIL_RETENTION_SECRET. */
export const dailyRetention = inngest.createFunction(
  { id: "daily-retention", name: "Remove data past plan retention", retries: 2, triggers: [{ cron: "17 3 * * *" }] },
  async ({ step }) => {
    const secret = (process.env.UNCOIL_RETENTION_SECRET ?? process.env.TRACIFY_RETENTION_SECRET);
    if (!secret) return { skipped: true, reason: "UNCOIL_RETENTION_SECRET is not set" };
    return step.run("purge", () => runRetention(secret));
  },
);
