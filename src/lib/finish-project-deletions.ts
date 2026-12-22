import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { cancelProjectSubscription } from "@/lib/cancel-project-subscription";
import type { getConvexClient } from "@/lib/convex";
import { deleteProjectAnalytics } from "@/lib/tinybird";

/** A deleted key can work for a short while from a server's cache and queued spans land later, so traces are cleared once more after this. */
const SETTLE_MS = 60 * 60 * 1000;

/**
 * Finishes project deletions: makes sure each deleted project's subscriptions will not renew and its traces are gone.
 * Every deletion is listed, however it was started. One that fails stays listed for the next run and is counted.
 */
export async function finishProjectDeletions(convex: ReturnType<typeof getConvexClient>, jobSecret: string, now = Date.now()) {
  type Deletion = { _id: Id<"projectDeletions">; deletedProjectId: string; subscriptionIds: string[]; deletedAt: number };
  const pending: Deletion[] = [];
  let cursor: string | null = null;
  do {
    const page: { deletions: Deletion[]; continueCursor: string | null } = await convex.query(api.retention.listProjectDeletions, { jobSecret, cursor });
    pending.push(...page.deletions);
    cursor = page.continueCursor;
  } while (cursor);

  // Loaded only when a deletion needs it, so the daily job does not pull in Stripe otherwise.
  const needsStripe = process.env.STRIPE_SECRET_KEY && pending.some((deletion) => deletion.subscriptionIds.length);
  const stripe = needsStripe ? (await import("@/lib/stripe")).getStripe() : null;
  let failed = 0;
  for (const deletion of pending) {
    try {
      let stopped = true;
      for (const id of deletion.subscriptionIds) {
        stopped = (await cancelProjectSubscription(stripe, id, deletion.deletedProjectId)) && stopped;
      }
      await deleteProjectAnalytics(deletion.deletedProjectId);
      if (!stopped) failed++;
      else if (now - deletion.deletedAt >= SETTLE_MS) await convex.mutation(api.retention.completeProjectDeletion, { jobSecret, deletionId: deletion._id });
    } catch (error) {
      failed++;
      console.error("Project deletion could not be finished", { projectId: deletion.deletedProjectId, error });
    }
  }
  return failed;
}
