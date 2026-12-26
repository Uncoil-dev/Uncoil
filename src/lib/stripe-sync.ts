import "server-only";
import Stripe from "stripe";
import type { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isCancelling, planForSubscription } from "@/lib/stripe";
import { aiCheckLevelForCents } from "@/lib/ai-check-packs";
import { AI_CHECK_LEVELS } from "@/lib/plan-limits";

type Sync = { stripe: Stripe; client: Pick<ConvexHttpClient, "mutation">; syncSecret: string };

const MAX_WRITES = 5;

/** Does something to a subscription. One that is already cancelled or gone is fine, anything else throws so the caller is retried. */
async function ignoringGone(act: () => Promise<unknown>) {
  try {
    await act();
  } catch (error) {
    const gone = error instanceof Stripe.errors.StripeError && (error.code === "resource_missing" || /(canceled|cancelled)/i.test(error.message));
    if (!gone) throw error;
  }
}

export const cancelIgnoringGone = (stripe: Stripe, subscriptionId: string) => ignoringGone(() => stripe.subscriptions.cancel(subscriptionId));

/** Marks an AI check level that we set to end, so one the customer stopped is never started again. */
const STOPPED_ON_FREE = "stoppedOnFree";
const stoppedByUs = (level: Stripe.Subscription) => level.metadata[STOPPED_ON_FREE] === "1";

/**
 * Lets AI check levels run out at the end of the month that is paid for, or undoes that. One whose payment is late stops at
 * once. Levels the customer already set to end are left alone both ways. Safe to repeat: each one is read from Stripe first.
 */
export async function changeAiCheckLevels(stripe: Stripe, { end = [], resume = [] }: { end?: string[]; resume?: string[] }) {
  for (const id of end) await ignoringGone(async () => {
    const level = await stripe.subscriptions.retrieve(id);
    if (level.status === "canceled") return;
    // Nothing is paid for ahead here, and Stripe would go on trying to collect until the end date.
    if (level.status === "past_due" || level.status === "unpaid") return void (await stripe.subscriptions.cancel(id));
    if (isCancelling(level)) return;
    await stripe.subscriptions.update(id, { cancel_at_period_end: true, metadata: { [STOPPED_ON_FREE]: "1" } });
  });
  for (const id of resume) await ignoringGone(async () => {
    const level = await stripe.subscriptions.retrieve(id);
    if (level.status === "canceled" || !stoppedByUs(level)) return;
    await stripe.subscriptions.update(id, { cancel_at_period_end: false, metadata: { [STOPPED_ON_FREE]: "" } });
  });
}

/** The parts of a subscription we store or decide on. */
function snapshot(subscription: Stripe.Subscription) {
  const item = subscription.items.data[0];
  return JSON.stringify([subscription.status, subscription.customer, subscription.metadata, isCancelling(subscription), item?.price.id, item?.price.unit_amount, item?.current_period_end]);
}

/**
 * Saves a subscription as it is at Stripe right now. Stripe's messages can arrive twice, late or in any order, and
 * their times are whole seconds, so a message only says which subscription to look at and never what to store.
 * Two messages handled at once could still save an older read last. Reading again after every save catches that:
 * whoever saves last also checks last. If this stops halfway, the route fails and Stripe sends the message again.
 */
async function saveCurrent<R>(stripe: Stripe, subscriptionId: string, save: (subscription: Stripe.Subscription) => Promise<R>): Promise<R> {
  let subscription = await stripe.subscriptions.retrieve(subscriptionId);
  for (let write = 0; write < MAX_WRITES; write++) {
    const result = await save(subscription);
    const now = await stripe.subscriptions.retrieve(subscriptionId);
    if (snapshot(now) === snapshot(subscription)) return result;
    subscription = now;
  }
  throw new Error(`Subscription ${subscriptionId} kept changing while it was being saved`);
}

/**
 * Brings a person's plan in step with Stripe. `projectId` names the project for plans bought before they moved to the
 * account, when the subscription itself does not. Returns "guest" for a plan nobody has claimed yet.
 */
export async function syncPlan({ stripe, client, syncSecret }: Sync, subscriptionId: string, projectId?: string) {
  const save = (id: string, project?: string) => saveCurrent(stripe, id, async (subscription) => {
    const { metadata } = subscription;
    if (metadata.guest === "1" && !metadata.projectId && !metadata.ownerId) return "guest" as const;
    const item = subscription.items.data[0];
    return client.mutation(api.billing.syncSubscription, {
      syncSecret,
      ignoreMissing: true,
      ownerId: metadata.ownerId || undefined,
      projectId: metadata.ownerId ? undefined : (metadata.projectId || project) as Id<"projects"> | undefined,
      stripeCustomerId: String(subscription.customer),
      stripeSubscriptionId: subscription.id,
      status: subscription.status,
      stripePriceId: item?.price.id,
      planTier: await planForSubscription(stripe, subscription),
      currentPeriodEnd: item?.current_period_end ? item.current_period_end * 1000 : undefined,
      cancelAtPeriodEnd: isCancelling(subscription),
    });
  });
  const result = await save(subscriptionId, projectId);
  // The account is on another plan as far as we know. The message that ended that one may still be on its way, so check it first.
  if (result === "guest" || !result.synced || !("blockedBy" in result) || !result.blockedBy) return result;
  const other = await save(result.blockedBy);
  const again = await save(subscriptionId, projectId);
  if (again === "guest" || !again.synced || other === "guest" || !other.synced) return again;
  // Both looked at the same projects, so what to end or resume comes from the last look that applied a plan.
  return { ...other, ...again, cancelAiCheckLevels: [...other.cancelAiCheckLevels, ...again.cancelAiCheckLevels] };
}

/** Brings a project's monthly AI check level in step with Stripe. Returns `cancelDuplicate` when the project already pays for another level. */
export async function syncAiCheckLevel({ stripe, client, syncSecret }: Sync, subscriptionId: string) {
  const save = (id: string) => saveCurrent(stripe, id, async (subscription) => {
    const result = await client.mutation(api.billing.setAiCheckLevel, {
      syncSecret,
      projectId: subscription.metadata.projectId as Id<"projects">,
      stripeSubscriptionId: subscription.id,
      status: subscription.status,
      // The paid price says the level, so an upgrade waiting on payment is not counted early.
      // A price that is no longer listed falls back to the level recorded when the subscription was bought.
      level: aiCheckLevelForCents(subscription.items.data[0]?.price.unit_amount) || (AI_CHECK_LEVELS as readonly number[]).find((level) => level === Number(subscription.metadata.level)) || 0,
      stoppedOnFree: stoppedByUs(subscription) && isCancelling(subscription),
    });
    // The customer took our end date off. Drop the mark too, or an end date they set later would look like ours.
    return { ...result, markIsStale: stoppedByUs(subscription) && !isCancelling(subscription) };
  });
  let result = await save(subscriptionId);
  if (result.blockedBy) {
    // A level that was stopped a moment ago may not have reached us yet. Without this check the newly paid one would be cancelled.
    await save(result.blockedBy);
    result = await save(subscriptionId);
  }
  if (result.change === "end") await changeAiCheckLevels(stripe, { end: [subscriptionId] });
  else if (result.change === "resume" || result.markIsStale) await changeAiCheckLevels(stripe, { resume: [subscriptionId] });
  return result;
}

/**
 * Ends the monthly AI check levels of projects on Free, where a level adds nothing, and resumes the ones whose project is
 * on a paid plan again. The webhook does this when a plan changes; this covers the changes Stripe sends nothing for, such
 * as an owner who leaves the workspace or a late payment whose 7 days ran out. One that fails does not hold up the rest:
 * the job fails at the end, so it is tried again.
 */
export async function matchAiCheckLevels(sync: { stripe: Stripe; client: Pick<ConvexHttpClient, "query" | "mutation">; syncSecret: string }) {
  let cursor: string | null = null;
  const total = { ended: 0, resumed: 0 };
  const failed: string[] = [];
  do {
    const page: { end: string[]; resume: string[]; continueCursor: string | null } = await sync.client.query(api.billing.aiCheckLevelChanges, { syncSecret: sync.syncSecret, cursor });
    for (const id of [...page.end, ...page.resume]) {
      try {
        await ignoringGone(async () => {
          // Saves the level as Stripe has it first, so a message we missed is made up for here.
          const { change } = await syncAiCheckLevel(sync, id);
          if (change === "end") total.ended++;
          if (change === "resume") total.resumed++;
        });
      } catch (error) {
        failed.push(id);
        console.error(JSON.stringify({ event: "ai_check_level.match_failed", subscriptionId: id, message: error instanceof Error ? error.message : String(error) }));
      }
    }
    cursor = page.continueCursor;
  } while (cursor);
  if (failed.length) throw new Error(`${failed.length} AI check levels could not be matched to their plan`);
  return total;
}
