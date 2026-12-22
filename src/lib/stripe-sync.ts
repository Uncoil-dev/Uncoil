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

/** Cancels a subscription; one that is already cancelled or gone is fine, anything else throws so the caller is retried. */
export async function cancelIgnoringGone(stripe: Stripe, subscriptionId: string) {
  try {
    await stripe.subscriptions.cancel(subscriptionId);
  } catch (error) {
    const gone = error instanceof Stripe.errors.StripeError && (error.code === "resource_missing" || /(canceled|cancelled)/i.test(error.message));
    if (!gone) throw error;
  }
}

/**
 * Stops every monthly AI check level whose project is on Free, where the level adds nothing. The webhook does this when
 * a plan changes; this covers the drops Stripe sends nothing for, such as an owner who leaves the workspace or a late
 * payment whose 7 days ran out. Returns how many it stopped.
 */
export async function stopUnusedAiCheckLevels({ stripe, client, syncSecret }: { stripe: Stripe; client: Pick<ConvexHttpClient, "query">; syncSecret: string }) {
  let cursor: string | null = null;
  let stopped = 0;
  do {
    const page: { subscriptionIds: string[]; continueCursor: string | null } = await client.query(api.billing.aiCheckLevelsOnFree, { syncSecret, cursor });
    for (const id of page.subscriptionIds) await cancelIgnoringGone(stripe, id);
    stopped += page.subscriptionIds.length;
    cursor = page.continueCursor;
  } while (cursor);
  return { stopped };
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
  if (result === "guest" || !result.synced || !result.blockedBy) return result;
  const other = await save(result.blockedBy);
  const again = await save(subscriptionId, projectId);
  if (again === "guest" || !again.synced || other === "guest" || !other.synced) return again;
  return { ...again, cancelAiCheckLevels: [...other.cancelAiCheckLevels, ...again.cancelAiCheckLevels] };
}

/** Brings a project's monthly AI check level in step with Stripe. Returns `cancelDuplicate` when the project already pays for another level. */
export async function syncAiCheckLevel({ stripe, client, syncSecret }: Sync, subscriptionId: string) {
  const save = (id: string) => saveCurrent(stripe, id, (subscription) => client.mutation(api.billing.setAiCheckLevel, {
    syncSecret,
    projectId: subscription.metadata.projectId as Id<"projects">,
    stripeSubscriptionId: subscription.id,
    status: subscription.status,
    // The paid price says the level, so an upgrade waiting on payment is not counted early.
    // A price that is no longer listed falls back to the level recorded when the subscription was bought.
    level: aiCheckLevelForCents(subscription.items.data[0]?.price.unit_amount) || (AI_CHECK_LEVELS as readonly number[]).find((level) => level === Number(subscription.metadata.level)) || 0,
  }));
  const result = await save(subscriptionId);
  if (!result.blockedBy) return result;
  // A level that was stopped a moment ago may not have reached us yet. Without this check the newly paid one would be cancelled.
  await save(result.blockedBy);
  return save(subscriptionId);
}
