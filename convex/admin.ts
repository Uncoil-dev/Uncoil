import { lastKeyUse } from "./projectApiKeys";
import { inboxRows } from "../src/lib/browser-lead";
import { query, type QueryCtx } from "./functions";
import { components } from "./_generated/api";
import { adminAccountEmail, passedAdminCode, requireAdmin, type AuthUser } from "./adminGuard";
import { attentionItems, followUpLists, noContactReason } from "./adminAttention";
import { isSetupCheckRun, minutesToFirstTrace } from "../src/lib/onboarding-runs";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { CAP, loadCustomerData } from "./adminCustomers";
import { preferencesFor } from "./notificationPreferences";

// Who may enter: see adminAccess.ts. More admins come from the same environment variables
// the lead inbox already uses (UNCOIL_LIBRARY_ADMIN_EMAILS, UNCOIL_ADMIN_USER_IDS).

/** Lets the app decide whether to show the Admin link, the page, and the code screen. Never throws. */
export const access = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    const email = identity ? await adminAccountEmail(ctx) : null;
    return { authenticated: !!identity, allowed: !!email, passed: !!email && (await passedAdminCode(ctx, email)) };
  },
});

/** Whether someone works in a workspace that already has a project, such as an invited teammate. */
async function hasTeamProject(ctx: QueryCtx, userId: string) {
  const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
    model: "member",
    where: [{ field: "userId", value: userId }],
    paginationOpts: { cursor: null, numItems: 50 },
  })) as { page: { organizationId: string }[] };
  for (const { organizationId } of page) {
    if (await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", organizationId)).first()) return true;
  }
  return false;
}

/** Whether someone turned setup emails off, by the link in an email or by the "Setup help" switch in account settings. */
async function refusesSetupEmail(ctx: QueryCtx, userId: string) {
  const optedOut = await ctx.db.query("emailOptOuts").withIndex("by_ownerId_scope", (q) => q.eq("ownerId", userId).eq("scope", "setup")).first();
  return optedOut !== null || !(await preferencesFor(ctx, userId)).operational;
}

export const overview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const now = Date.now();
    const dayAgo = new Date(now - 24 * 3600 * 1000).toISOString();
    const weekAgo = new Date(now - 7 * 24 * 3600 * 1000).toISOString();

    const { projectDocs, internalDocs, latestRunAt, internalOwners, runDocs, runsTruncated, alertDocs, openAlertCount, alertsTruncated, ruleDocs, auditDocs } = await loadCustomerData(ctx);

    const userPage = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "user",
      paginationOpts: { cursor: null, numItems: CAP + internalOwners.size },
      sortBy: { field: "createdAt", direction: "desc" },
    })) as { page: AuthUser[]; isDone: boolean };
    // Everyone, test accounts tagged. Totals, leads and follow-up lists use only the customers.
    const everyone = userPage.page.map((u) => ({
      id: String(u.id ?? u._id ?? u.email),
      name: u.name,
      email: u.email,
      verified: u.emailVerified,
      signedUpAt: u.createdAt,
      test: internalOwners.has(String(u.id ?? u._id ?? u.email)),
    }));
    const users = everyone.filter((u) => !u.test).slice(0, CAP);
    const userById = new Map(everyone.map((u) => [u.id, u]));
    const projectsByOwner = new Map<string, number>();
    for (const p of projectDocs) {
      const ownerId = p.ownerId ?? p.clerkUserId;
      if (ownerId) projectsByOwner.set(ownerId, (projectsByOwner.get(ownerId) ?? 0) + 1);
    }
    const usersWithProjects = users.map((u) => ({ ...u, projectCount: projectsByOwner.get(u.id) ?? 0 }));
    for (const p of internalDocs) {
      const ownerId = p.ownerId ?? p.clerkUserId;
      if (ownerId) projectsByOwner.set(ownerId, (projectsByOwner.get(ownerId) ?? 0) + 1);
    }
    const allUsers = everyone.map((u) => ({ ...u, projectCount: projectsByOwner.get(u.id) ?? 0 }));
    // Oldest real run per project (setup checks skipped), for time-to-first-trace.
    const firstRunAt = new Map<string, number>();
    const shownInternal = internalDocs.slice(0, 100);
    for (const p of [...projectDocs, ...shownInternal]) {
      const early = await ctx.db.query("agentRuns").withIndex("by_projectId_createdAt", (q) => q.eq("projectId", p._id)).order("asc").take(5);
      const first = early.find((r) => !isSetupCheckRun(r.runId));
      if (first) firstRunAt.set(p._id, Date.parse(first.createdAt ?? first.startedAt));
    }
    const toRow = (p: (typeof projectDocs)[number]) => ({
      id: p._id,
      test: p.isInternalTest === true,
      name: p.name,
      plan: projectPlanTier(p, Date.now()),
      subscription: p.stripeSubscriptionStatus ?? null,
      hasApiKey: p.apiKeyStatus === "active",
      lastKeyUseAt: lastKeyUse(p),
      createdAt: p.createdAt ?? p._creationTime,
      minutesToFirstTrace: minutesToFirstTrace(p.createdAt ?? p._creationTime, firstRunAt.get(p._id)),
      periodEnd: p.subscriptionCurrentPeriodEnd ?? null,
      cancelling: p.cancelAtPeriodEnd ?? false,
      owner: p.ownerId ?? p.clerkUserId ?? p.clerkOrgId ?? null,
      ownerEmail: userById.get(p.ownerId ?? p.clerkUserId ?? "")?.email ?? null,
      ownerName: userById.get(p.ownerId ?? p.clerkUserId ?? "")?.name ?? null,
    });
    const projects = projectDocs.map(toRow);
    const allProjects = [...projects, ...shownInternal.map(toRow)];
    const nameById = new Map(projectDocs.map((p) => [p._id as string, p.name]));

    const runs24h = runDocs.filter((r) => r.startedAt >= dayAgo);
    const runs7d = runDocs.filter((r) => r.startedAt >= weekAgo);
    const sum = (rows: typeof runDocs, f: (r: (typeof runDocs)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
    const usageByProject = new Map<string, { runs: number; spans: number; costUsd: number; failed: number }>();
    for (const r of runs7d) {
      const row = usageByProject.get(r.projectId) ?? { runs: 0, spans: 0, costUsd: 0, failed: 0 };
      row.runs += 1; row.spans += r.spanCount; row.costUsd += r.totalCostUsd; row.failed += r.status === "failed" ? 1 : 0;
      usageByProject.set(r.projectId, row);
    }
    const usage = [...usageByProject.entries()]
      .map(([projectId, u]) => ({ projectId, project: nameById.get(projectId) ?? "Deleted project", ...u }))
      .sort((a, b) => b.runs - a.runs).slice(0, 25);

    const alerts = alertDocs.map((a) => ({
      id: a._id, type: a.type, message: a.message, state: a.state ?? "active",
      project: nameById.get(a.projectId) ?? "Deleted project", triggeredAt: a.triggeredAt,
    }));
    const leadDocs = await inboxRows(ctx.db.query("leadSubmissions").withIndex("by_createdAt").order("desc"), CAP);
    const leads = leadDocs.map((l) => ({
      id: l._id, name: l.name, email: l.email, company: l.company ?? null, intent: l.intent, message: l.message ?? null,
      status: l.status, source: l.sourcePath, emailStatus: l.internalEmailStatus ?? null, createdAt: l.createdAt,
    }));
    const answerDocs = await ctx.db.query("onboardingAnswers").withIndex("by_createdAt").order("desc").take(CAP);
    const answers = answerDocs.map((a) => ({ id: a._id, email: a.email ?? null, name: a.name ?? null, answer: a.answer, createdAt: a.createdAt }));
    const feedbackDocs = await ctx.db.query("userFeedback").withIndex("by_updatedAt").order("desc").take(CAP);
    const feedback = feedbackDocs.map((f) => ({
      id: f._id, email: f.email ?? null, name: f.name ?? null, heardFrom: f.heardFrom ?? null, building: f.building ?? null,
      teamSize: f.teamSize ?? null, surveyStatus: f.surveyStatus ?? null, surveyAt: f.surveyAt ?? null,
      fixHelped: f.fixHelped ?? null, fixComment: f.fixComment ?? null, fixRatedAt: f.fixRatedAt ?? null, updatedAt: f.updatedAt,
    }));
    const adminAuditDocs = await ctx.db.query("adminAuditLog").withIndex("by_createdAt").order("desc").take(100);
    const audit = [
      ...auditDocs.map((a) => ({
        id: String(a._id), actor: a.actorEmail ?? a.actorId, action: a.action, summary: a.summary,
        project: nameById.get(a.projectId) ?? "Deleted project", createdAt: a.createdAt,
      })),
      ...adminAuditDocs.map((a) => ({ id: String(a._id), actor: a.actorEmail, action: a.action, summary: a.summary, project: "Admin", createdAt: a.createdAt })),
    ].sort((x, y) => y.createdAt - x.createdAt).slice(0, 200);

    // Real customers worth a message: signed up but never made a project, made one but sent nothing, or went quiet.
    const lists = followUpLists({ now, users: usersWithProjects, projects, latestRunAt });
    const sending = new Set(projects.filter((p) => p.minutesToFirstTrace != null).map((p) => p.owner));
    const reasonFor = async (owner: string | null, sendsElsewhere: boolean) =>
      noContactReason({ verified: owner ? userById.get(owner)?.verified : undefined, refused: owner !== null && (await refusesSetupEmail(ctx, owner)), sendsElsewhere });
    const noProject = [];
    // An invited teammate works in the team's project, so having none of their own is not being stuck.
    for (const u of lists.noProject) {
      if (noProject.length >= 50) break;
      if (!(await hasTeamProject(ctx, u.id))) noProject.push({ ...u, noContact: await reasonFor(u.id, false) });
    }
    const followUp = {
      noProject,
      noFirstTrace: await Promise.all(lists.noFirstTrace.map(async (p) => ({ ...p, noContact: await reasonFor(p.owner, sending.has(p.owner)) }))),
      stopped: await Promise.all(lists.stopped.map(async (p) => ({ ...p, noContact: await reasonFor(p.owner, false) }))),
    };

    const planCounts: Record<string, number> = { free: 0, pro: 0, team: 0, enterprise: 0 };
    for (const p of projects) planCounts[p.plan] = (planCounts[p.plan] ?? 0) + 1;

    const recentRuns = runDocs.slice(0, 30).map((r) => ({
      id: r._id, runId: r.runId, status: r.status, project: nameById.get(r.projectId) ?? "Deleted project",
      model: r.primaryModel ?? null, spans: r.spanCount, costUsd: r.totalCostUsd, startedAt: r.startedAt,
    }));

    // Last 14 days, one bucket per UTC day, oldest first. Powers the charts.
    const DAY = 24 * 3600 * 1000;
    const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const series = Array.from({ length: 14 }, (_, i) => {
      const day = dayKey(now - (13 - i) * DAY);
      return { day, signups: 0, runs: 0, failed: 0, costUsd: 0 };
    });
    const byDay = new Map(series.map((d) => [d.day, d]));
    for (const u of users) { const d = byDay.get(dayKey(u.signedUpAt)); if (d) d.signups += 1; }
    for (const r of runDocs) {
      const d = byDay.get(r.startedAt.slice(0, 10));
      if (!d) continue;
      d.runs += 1; d.costUsd += r.totalCostUsd; if (r.status === "failed") d.failed += 1;
    }

    // Things a person should look at first.
    const pastDue = projects.filter((p) => p.subscription === "past_due" || p.subscription === "unpaid");
    const attention = attentionItems({
      newLeads: leads.filter((l) => l.status === "new").length,
      pastDue: pastDue.length,
      activeAlerts: openAlertCount,
      failedRuns24h: runs24h.filter((r) => r.status === "failed").length,
      stuckCustomers: followUp.noFirstTrace.length + followUp.stopped.length,
      unverifiedSignups7d: users.filter((u) => !u.verified && u.signedUpAt >= now - 7 * DAY).length,
    });

    return {
      generatedAt: now,
      series,
      attention,
      capped: { users: !userPage.isDone, projects: projectDocs.length >= CAP, runs: runsTruncated, alerts: alertsTruncated },
      totals: {
        users: users.length,
        verifiedUsers: users.filter((u) => u.verified).length,
        signups7d: users.filter((u) => u.signedUpAt >= now - 7 * 24 * 3600 * 1000).length,
        projects: projects.length,
        projectsWithKey: projects.filter((p) => p.hasApiKey).length,
        paidProjects: projects.filter((p) => p.plan !== "free").length,
        runs24h: runs24h.length, runs7d: runs7d.length,
        spans7d: sum(runs7d, (r) => r.spanCount),
        cost24hUsd: sum(runs24h, (r) => r.totalCostUsd),
        cost7dUsd: sum(runs7d, (r) => r.totalCostUsd),
        failed7d: runs7d.filter((r) => r.status === "failed").length,
        activeAlerts: openAlertCount,
        alertRules: ruleDocs.length,
      },
      planCounts,
      leads,
      answers,
      feedback,
      newLeads: leads.filter((l) => l.status === "new").length,
      audit,
      users: usersWithProjects,
      allUsers,
      projects,
      allProjects,
      followUp,
      usage,
      alerts,
      recentRuns,
    };
  },
});

