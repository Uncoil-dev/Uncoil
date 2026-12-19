import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { splitInternalProjects } from "../src/lib/internal-test";

export const CAP = 500;
// Recent runs and alerts are read per customer project, so internal test traffic can never push a customer's rows out of the totals.
const RUNS_PER_PROJECT = 30;
const RECENT_ALERTS = 100;
const OPEN_ALERTS_CAP = 1000;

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

  // Alerts are read across all projects, not per project: the open ones by index (legacy rows have no state and count as open),
  // and the newest rows for the list. Flagged test projects are skipped, so the cost does not grow with the number of projects.
  const keep = (alert: Doc<"alerts">) => !internalIds.has(alert.projectId as string);
  const openAlerts: Doc<"alerts">[] = [];
  for (const state of ["active", undefined] as const) {
    for await (const alert of ctx.db.query("alerts").withIndex("by_state_and_triggeredAt", (q) => q.eq("state", state)).order("desc")) {
      if (!keep(alert)) continue;
      openAlerts.push(alert);
      if (openAlerts.length >= OPEN_ALERTS_CAP) break;
    }
    if (openAlerts.length >= OPEN_ALERTS_CAP) break;
  }
  const recentAlerts: Doc<"alerts">[] = [];
  for await (const alert of ctx.db.query("alerts").order("desc")) {
    if (!keep(alert)) continue;
    recentAlerts.push(alert);
    if (recentAlerts.length >= RECENT_ALERTS) break;
  }
  const byId = new Map([...recentAlerts, ...openAlerts].map((alert) => [alert._id as string, alert]));
  const alertDocs = [...byId.values()].sort((a, b) => (a.triggeredAt < b.triggeredAt ? 1 : -1));
  const openAlertCount = openAlerts.length;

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
  return { projectDocs, internalOwners, runDocs, runsTruncated, alertDocs, openAlertCount, ruleDocs, auditDocs };
}
