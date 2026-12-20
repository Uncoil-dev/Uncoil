import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { splitInternalProjects } from "../src/lib/internal-test";

export const CAP = 500;
// Recent runs and alerts are read per customer project, so internal test traffic can never push a customer's rows out of the totals.
const RUNS_PER_PROJECT = 30;
const ALERTS_PER_PROJECT = 5;

/**
 * The rows behind the admin totals, without Uncoil's own flagged test projects.
 * Flagged projects are found by index and every other table is read per customer project (or skipped past
 * flagged rows), so the query limits only ever count customer data.
 */
export async function loadCustomerData(ctx: QueryCtx) {
  const internalDocs = await ctx.db.query("projects").withIndex("by_isInternalTest", (q) => q.eq("isInternalTest", true)).take(1000);
  const projectDocs = await ctx.db.query("projects").order("desc").filter((q) => q.neq(q.field("isInternalTest"), true)).take(CAP);
  const { internalIds, internalOwners: flaggedOwners } = splitInternalProjects(internalDocs);
  // An account that also owns a real project still counts as a customer.
  const customerOwners = new Set(projectDocs.map((p) => p.ownerId ?? p.clerkUserId));
  const internalOwners = new Set([...flaggedOwners].filter((id) => !customerOwners.has(id)));

  const runsByProject = await Promise.all(projectDocs.map((p) =>
    ctx.db.query("agentRuns").withIndex("by_projectId_createdAt", (q) => q.eq("projectId", p._id)).order("desc").take(RUNS_PER_PROJECT)));
  const runsTruncated = runsByProject.some((rows) => rows.length >= RUNS_PER_PROJECT);
  const runDocs = runsByProject.flat().sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));

  const alertsByProject = await Promise.all(projectDocs.map((p) =>
    ctx.db.query("alerts").withIndex("by_projectId", (q) => q.eq("projectId", p._id)).order("desc").take(ALERTS_PER_PROJECT)));
  const alertDocs = alertsByProject.flat().sort((a, b) => (a.triggeredAt < b.triggeredAt ? 1 : -1)).slice(0, 100);

  const ruleDocs: Doc<"alertRules">[] = [];
  for await (const rule of ctx.db.query("alertRules").order("desc")) {
    if (internalIds.has(rule.projectId as string)) continue;
    ruleDocs.push(rule);
    if (ruleDocs.length >= CAP) break;
  }
  const auditDocs: Doc<"auditLogs">[] = [];
  for await (const entry of ctx.db.query("auditLogs").order("desc")) {
    if (internalIds.has(entry.projectId as string)) continue;
    auditDocs.push(entry);
    if (auditDocs.length >= 200) break;
  }
  // Newest run per customer project, for "stopped sending data".
  const latestRunAt = new Map(projectDocs.flatMap((p, i) => (runsByProject[i][0] ? [[p._id as string, runsByProject[i][0].startedAt] as const] : [])));
  return { projectDocs, internalDocs, latestRunAt, internalOwners, runDocs, runsTruncated, alertDocs, ruleDocs, auditDocs };
}
