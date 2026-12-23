import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isAuthenticated } from "@/lib/auth-server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { deleteProjectAnalytics } from "@/lib/tinybird";
import { getStripe } from "@/lib/stripe";
import { cancelProjectSubscription } from "@/lib/cancel-project-subscription";

/** Permanently deletes a project and all of its data. Needs the exact project name and the word DELETE. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!(await isAuthenticated())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { confirmationName?: unknown; confirmationWord?: unknown } | null;
  if (typeof body?.confirmationName !== "string" || typeof body.confirmationWord !== "string") {
    return NextResponse.json({ error: "Type the project name and the word DELETE to confirm." }, { status: 400 });
  }
  const convex = await getAuthedConvexClient();
  const id = projectId as Id<"projects">;

  // Check the confirmation and admin rights before touching any analytics data.
  let project;
  try {
    project = await convex.query(api.projectData.exportProject, { projectId: id });
  } catch {
    return NextResponse.json({ error: "Only project admins can delete a project." }, { status: 403 });
  }
  if (body.confirmationName !== project.name || body.confirmationWord !== "DELETE") {
    return NextResponse.json({ error: "The name or the word DELETE does not match." }, { status: 400 });
  }

  // Stripe goes first: a missed step there keeps charging the customer, and stopping a renewal deletes nothing.
  const subscriptions = await convex.query(api.projects.subscriptionsToStopOnDelete, { projectId: id }).catch(() => null);
  if (!subscriptions) return NextResponse.json({ error: "The project's billing could not be read, so nothing was deleted. Try again in a moment." }, { status: 503 });
  const stripe = process.env.STRIPE_SECRET_KEY ? getStripe() : null;
  for (const subscription of subscriptions) {
    if (!(await cancelProjectSubscription(stripe, subscription, projectId))) {
      return NextResponse.json({ error: "The project's subscription could not be stopped, so nothing was deleted. Try again in a moment." }, { status: 503 });
    }
  }
  const billingNote = subscriptions.length ? " The project's own subscription will not renew." : "";
  try {
    await deleteProjectAnalytics(projectId);
  } catch (error) {
    console.error("Project analytics deletion failed:", error);
    return NextResponse.json({ error: `Trace storage could not be fully cleared, so the project was not deleted.${billingNote} Try again in a moment.` }, { status: 503 });
  }
  try {
    // This also lists the deletion for the daily job, which checks both steps above once more.
    await convex.mutation(api.projects.deleteProject, { projectId: id, confirmationName: body.confirmationName, confirmationWord: body.confirmationWord });
  } catch (error) {
    console.error("Project deletion failed:", error);
    return NextResponse.json({ error: `The traces were cleared, but deleting the project did not go through.${billingNote} Reload the page: if the project is still there, try again.` }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
