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

  try {
    await deleteProjectAnalytics(projectId);
  } catch (error) {
    console.error("Project analytics deletion failed:", error);
    return NextResponse.json({ error: "Trace storage could not be cleared, so nothing was deleted. Try again in a moment." }, { status: 503 });
  }
  // Read the AI check level subscription before the project row disappears.
  const billing = await convex.query(api.projects.getProjectForAdmin, { projectId: id }).catch(() => null);
  let deleted: { cancelSubscriptionId: string | null } | null;
  try {
    deleted = await convex.mutation(api.projects.deleteProject, { projectId: id, confirmationName: body.confirmationName, confirmationWord: body.confirmationWord });
  } catch (error) {
    console.error("Project deletion failed:", error);
    return NextResponse.json({ error: "The project could not be deleted. Try again." }, { status: 500 });
  }
  // The account's plan outlives its projects. Only an extra old plan that could not move to the account is stopped.
  if (deleted?.cancelSubscriptionId) {
    await cancelProjectSubscription(process.env.STRIPE_SECRET_KEY ? getStripe() : null, deleted.cancelSubscriptionId, projectId);
  }
  // The monthly AI check level is its own subscription; once the project is gone nothing else would ever stop it.
  if (billing?.aiCheckLevelSubscriptionId) {
    await cancelProjectSubscription(process.env.STRIPE_SECRET_KEY ? getStripe() : null, billing.aiCheckLevelSubscriptionId, projectId);
  }
  return NextResponse.json({ ok: true });
}
