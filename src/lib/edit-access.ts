import type { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

/**
 * For routes that spend a project's model budget on work only editors do. Returns a 403 with `message` for a role that
 * can read but not edit, or null when the caller may go on. Call it before the first model call. The AI check allowance
 * itself stays open to every member, because Ask AI uses it too.
 */
export async function denyWithoutEditAccess(convex: ConvexHttpClient, projectId: string, message: string) {
  const access = await convex.query(api.projects.myAccess, { projectId: projectId as Id<"projects"> });
  return access?.canChange ? null : Response.json({ error: message }, { status: 403 });
}
