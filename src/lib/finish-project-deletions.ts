import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { cancelProjectSubscription } from "@/lib/cancel-project-subscription";
import type { getConvexClient } from "@/lib/convex";
import { deleteProjectAnalytics } from "@/lib/tinybird";

/** A deleted key can work for a short while from a server's cache and queued spans land later, so traces are cleared once more after this. */
const SETTLE_MS = 60 * 60 * 1000;
/** Longer than a checkout can stay open plus the days Stripe keeps resending a message. */
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Finishes project deletions: makes sure each deleted project's subscriptions will not renew and its traces and records are gone.
 * Every deletion is listed, however it was started. One that fails stays listed for the next run and is counted.
 */
export async function finishProjectDeletions(convex: ReturnType<typeof getConvexClient>, jobSecret: string, now = Date.now()) {
  type Deletion = { _id: Id<"projectDeletions">; deletedProjectId: string; subscriptionIds: string[]; deletedAt: number; finishedAt?: number };
  const all: Deletion[] = [];
  let cursor: string | null = null;
  do {
    const page: { deletions: Deletion[]; continueCursor: string | null } = await convex.query(api.retention.listProjectDeletions, { jobSecret, cursor });
    all.push(...page.deletions);
    cursor = page.continueCursor;
  } while (cursor);

  const pending = all.filter((deletion) => !deletion.finishedAt);
  // Loaded only when a deletion needs it, so the daily job does not pull in Stripe otherwise.
  const needsStripe = process.env.STRIPE_SECRET_KEY && pending.some((deletion) => deletion.subscriptionIds.length);
  const stripe = needsStripe ? (await import("@/lib/stripe")).getStripe() : null;
  let failed = 0;
  for (const deletion of all) {
    const age = now - deletion.deletedAt;
    try {
      if (deletion.finishedAt) {
        if (age >= REMEMBER_MS) await convex.mutation(api.retention.settleProjectDeletion, { jobSecret, deletionId: deletion._id, forget: true });
        continue;
      }
      let stopped = true;
      for (const id of deletion.subscriptionIds) {
        if (await convex.query(api.retention.isPlanInUse, { jobSecret, stripeSubscriptionId: id })) continue;
        stopped = (await cancelProjectSubscription(stripe, id, deletion.deletedProjectId)) && stopped;
      }
      await deleteProjectAnalytics(deletion.deletedProjectId);
      if (!stopped) failed++;
      else if (age >= SETTLE_MS) {
        const { settled } = await convex.mutation(api.retention.settleProjectDeletion, { jobSecret, deletionId: deletion._id, forget: false });
        if (!settled) {
          failed++;
          console.error("A deleted project still had records, which are being cleared again", { projectId: deletion.deletedProjectId });
        }
      }
    } catch (error) {
      failed++;
      console.error("Project deletion could not be finished", { projectId: deletion.deletedProjectId, error });
    }
  }
  return failed;
}
