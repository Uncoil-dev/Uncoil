import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { reportHandledError } from "@/lib/crash-report";
import { inngest } from "@/lib/inngest";
import { failedRunMessage } from "@/lib/run-failed-message";
import { followUpEventData } from "@/lib/span-follow-up";
import type { SpanEvent } from "@/lib/span-pipeline";

/**
 * Queues the background work of a stored span. When the queue cannot be reached, the alert of a failed run is recorded right
 * away, because nothing sends it later. Convex keeps one alert per run, so a job that was queued after all adds no second one.
 * Throws the queue's error, so the caller can report it.
 */
export async function queueFollowUp(span: SpanEvent) {
  const event = followUpEventData(span);
  try {
    await inngest.send({ name: "uncoil/span.received", data: event });
  } catch (error) {
    if (span.spanType === "error") {
      await getConvexClient().mutation(api.alerts.createFromServer, {
        serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", projectId: span.projectDocId as Id<"projects">, runId: span.runId, type: "run_failed",
        message: failedRunMessage(event), triggeredAt: new Date().toISOString(), failingStep: span.toolName || undefined,
      }).catch((alertError: unknown) => reportHandledError("alert of a failed run, with the queue down", alertError));
    }
    throw error;
  }
}
