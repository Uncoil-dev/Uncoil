import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { reportHandledError } from "@/lib/crash-report";
import { ConnectionNotCheckedError, getProjectLlm } from "@/lib/project-llm";

const noConnectionCache = new Map<string, number>();
import { inngest } from "@/lib/inngest";
import { recordJobRun } from "@/lib/job-health";
import { noEvaluatorsCache, noWholeRunCheckCache } from "@/lib/ingest-cache";
import { recordRunSummary, recordSessionSummary, storeSpanRow, type SpanEvent } from "@/lib/span-pipeline";
import { runRetention } from "@/lib/retention-job";
import { convexSiteUrl } from "./convex-site-url.ts";
import { redactErrorText } from "./redaction.ts";
import { noErrorMessage } from "./run-failed-message.ts";

/**
 * Puts a job that ran out of retries into the owner's error digest. Without this a lost span or alert
 * only shows in the Inngest UI, which nobody watches.
 */
export function reportFinalFailure(job: string, error: unknown) {
  return reportHandledError(`background job ${job} failed after retries`, error);
}

const readsWholeRun = (spanType: string, projectDocId: string) => spanType === "run_end" && !noEvaluatorsCache.get(projectDocId) && !noWholeRunCheckCache.get(projectDocId);

/**
 * Milestone 2 activation pipeline:
 * write the span to Tinybird, then update Convex so onboarding can react.
 */
const SPAN_RETRIES = 3;

export const processSpan = inngest.createFunction(
  {
    id: "process-span",
    name: "Process ingested span",
    retries: SPAN_RETRIES,
    // At most 5 spans per project run at once: one noisy project cannot use up the shared run slots, and 5 is the plan limit Inngest accepts when syncing.
    concurrency: { limit: 5, key: "event.data.projectDocId" },
    triggers: [{ event: "uncoil/span.received" }],
    onFailure: ({ error }) => reportFinalFailure("process-span", error),
  },
  async ({ event, step, attempt }) => {
    const span = event.data;

    // /api/ingest and /api/otel store spans themselves before acknowledging them; only older queued events still need storing here.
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

    // A check of the whole run needs its last steps, which can arrive just after its end. The caches may change between
    // two passes of this function; the worst that does is a wait that was not needed.
    if (readsWholeRun(span.spanType, span.projectDocId)) await step.sleep("wait-for-last-steps", "15s");

    // Convex saves the scores and sends any monitor alert they cause in the same transaction, so there is nothing to send from here.
    const graded = await step.run("online-evaluation", async () => {
      const convexSite = convexSiteUrl();
      const evaluationSecret = process.env.EVALUATION_INTERNAL_SECRET;
      if (!convexSite || !evaluationSecret || !span.spanId) return { skipped: true };
      // Projects with no online evaluators are remembered for a minute, so most spans never call Convex here.
      if (noEvaluatorsCache.get(span.projectDocId)) return { skipped: true, reason: "no-evaluators" };
      try {
        // A project's own model connection grades on its own key, so it is not held to the Free daily AI check limit.
        // Projects without a connection are remembered for a minute, so most spans skip the lookup.
        const noConnectionUntil = noConnectionCache.get(span.projectDocId) ?? 0;
        // A connection that can't be used is reported to Convex, which then skips the AI checks. It is never swapped for Uncoil's key.
        // When the lookup itself failed, neither is sent: Convex then grades only if the project has no connection, and answers 409 otherwise.
        let judgeUnusable = false;
        let notChecked = false;
        const own = noConnectionUntil > Date.now() ? null : await getProjectLlm(getConvexClient(), span.projectDocId, true).catch((error: unknown) => { if (error instanceof ConnectionNotCheckedError) notChecked = true; else judgeUnusable = true; return null; });
        if (!own && !judgeUnusable && !notChecked) noConnectionCache.set(span.projectDocId, Math.max(noConnectionUntil, Date.now() + 60_000));
        // Events for stored spans carry only ids, so the text to grade is read back from span storage.
        const text = span.input === undefined
          ? await (await import("@/lib/tinybird")).getStoredSpanText(span.projectId ?? span.projectDocId, span.runId, span.spanId, span.streamSequence)
          : { input: span.input, output: span.output, metadata: JSON.stringify(span.metadata ?? {}), tags: span.tags };
        // A span that is no longer stored (deleted or past retention) is not graded on empty text.
        if (!text) return { skipped: true, reason: "span-not-stored" };
        const run = readsWholeRun(span.spanType, span.projectDocId) ? (await (await import("@/lib/judge-run")).readJudgeRun(span.projectId ?? span.projectDocId, span.runId, span.spanId))?.run : undefined;
        const response = await fetch(`${convexSite}/evaluation/online`, {
          method: "POST",
          // A stalled evaluation call must not hold the span's background run open until the platform kills it. A judge that reads the whole run is slower.
          signal: AbortSignal.timeout(run ? 60_000 : 10_000),
          headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": evaluationSecret },
          body: JSON.stringify({
            projectId: span.projectDocId,
            traceId: span.runId,
            spanId: span.spanId,
            spanType: span.spanType,
            input: text.input ?? "",
            output: text.output ?? "",
            modelId: span.modelId ?? "",
            environment: span.environment || undefined,
            tags: text.tags,
            metadata: text.metadata || "{}",
            run,
            judge: own ? { apiKey: own.apiKey, baseUrl: own.baseUrl, model: own.model, provider: own.provider } : undefined,
            judgeUnusable: judgeUnusable || undefined,
            hasAiSwitch: true,
            // On the last try the AI checks are skipped instead, so the checks and alerts that need no AI still run.
            readsConnectionAgain: (attempt ?? 0) < SPAN_RETRIES,
          }),
        });
        if (!response.ok) {
          console.error("Online evaluation failed", { runId: span.runId, spanId: span.spanId, status: response.status });
          // The project has a connection this step did not know about (just added, or the lookup failed): read it on the retry.
          if (response.status === 409) {
            noConnectionCache.delete(span.projectDocId);
            throw new Error("The project's own model connection was not read, so this step is tried again");
          }
          // Server errors are transient: fail the step so Inngest retries it. Client errors will not improve on retry.
          if (response.status >= 500) throw new Error(`Online evaluation returned ${response.status}`);
        }
        if (response.ok) {
          const body = await response.json().catch(() => null) as { noEvaluators?: boolean; readsRun?: boolean; results?: Array<{ resultId?: string; evaluatorId?: string; scoreName?: string; value?: number | boolean | string; status?: string; looksWrong?: string }> } | null;
          if (body?.noEvaluators) noEvaluatorsCache.set(span.projectDocId, true);
          if (body?.readsRun === false) noWholeRunCheckCache.set(span.projectDocId, true);
          const tinybird = await import("@/lib/tinybird");
          for (const result of body?.results ?? []) {
            if (!result.resultId || !result.evaluatorId || !result.scoreName || result.value === undefined) continue;
            const dataType = typeof result.value === "number" ? "numeric" : typeof result.value === "boolean" ? "boolean" : "categorical";
            await tinybird.ingestEvaluationScore({ scoreId: result.resultId, projectId: span.projectDocId, traceId: span.runId, evaluatorId: result.evaluatorId, scoreName: result.scoreName, dataType, valueNumeric: typeof result.value === "number" ? result.value : 0, valueBoolean: typeof result.value === "boolean" ? result.value : false, valueCategorical: typeof result.value === "string" ? result.value : "", status: result.status ?? "passed", modelId: span.modelId ?? "", environment: span.environment ?? "", createdAt: new Date().toISOString() }).catch((error) => console.error("Evaluation score was not stored", { runId: span.runId, spanId: span.spanId, evaluatorId: result.evaluatorId, error }));
          }
          return { skipped: false, status: response.status, looksWrong: body?.results?.find((result) => result.looksWrong !== undefined)?.looksWrong };
        }
        return { skipped: false, status: response.status };
      } catch (error) {
        console.error("Online evaluation failed", { runId: span.runId, spanId: span.spanId, error });
        // Timeouts, network errors and 5xx responses are rethrown so the step retries instead of dropping the evaluation.
        throw error;
      }
    });

    // A step of its own, so trying it again never grades or stores a score twice.
    const looksWrong = graded && "looksWrong" in graded ? graded.looksWrong : undefined;
    if (looksWrong !== undefined) await step.run("report-wrong-answer", async () => (await import("@/lib/judge-run")).reportWrongAnswer(span.projectId ?? span.projectDocId, span.runId, looksWrong));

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
            message: failedRunMessage(span),
            triggeredAt: new Date().toISOString(),
            failingStep: span.toolName || undefined,
          },
        });
      }
    });

    return { ok: true, spanId: span.spanId };
  },
);

/** The step's own error for the alert and failure email, without keys, passwords and tokens, cut to 500 characters; a generic line when the step sent none. */
function failedRunMessage(span: { runId?: unknown; errorType?: unknown; errorMessage?: unknown }): string {
  const text = [span.errorType, span.errorMessage].map((part) => (typeof part === "string" ? part.trim() : "")).filter(Boolean).join(": ");
  if (!text) return noErrorMessage(String(span.runId));
  // Cleaned before the cut, because half a secret is harder to recognize.
  const shown = redactErrorText(text);
  return shown.length > 500 ? `${shown.slice(0, 499)}…` : shown;
}

export const processAlert = inngest.createFunction(
  {
    id: "process-alert",
    name: "Process alert",
    triggers: [{ event: "uncoil/alert.triggered" }],
    onFailure: ({ error }) => reportFinalFailure("process-alert", error),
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
    const result = await step.run("purge", () => runRetention(secret));
    await recordJobRun("daily-retention");
    return result;
  },
);

/** Every day at 03:47 UTC, after the workspace plans are refreshed: end monthly AI check levels whose project is on Free, and resume the ones we ended once a plan covers it again. */
export const matchAiCheckLevelsNightly = inngest.createFunction(
  { id: "match-ai-check-levels", name: "Match AI check levels to plans", retries: 2, triggers: [{ cron: "47 3 * * *" }] },
  async ({ step }) => {
    const syncSecret = process.env.STRIPE_SYNC_SECRET;
    if (!process.env.STRIPE_SECRET_KEY || !syncSecret) return { skipped: true, reason: "Stripe is not set up" };
    return await step.run("match", async () => {
      // Loaded here, so the other jobs do not pull in Stripe.
      const [{ getStripe }, { matchAiCheckLevels }] = await Promise.all([import("@/lib/stripe"), import("@/lib/stripe-sync")]);
      return matchAiCheckLevels({ stripe: getStripe(), client: getConvexClient(), syncSecret });
    });
  },
);
