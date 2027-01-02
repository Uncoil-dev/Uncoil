import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, internalQuery, mutation, query } from "./functions";
import type { QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { ownerEmail, projectContact } from "./ownerEmail";
import { canAccessProject, canAdminProject } from "./projects";
import { sendEmail } from "./notify";
import { siteBase } from "./alertMessages";
import { budgetUsedUp, canGiveBack } from "./freeAiBudget";
import { DEFAULT_JUDGE_MODEL } from "./autoScoring";
import { requireServer } from "./serverAuth";
import { roleCanChange } from "./memberRoles";
import { readProject, recordAudit, requireAdmin } from "./settingsAccess";
import { isSelfHosted } from "../src/lib/self-hosted";
import { HOSTED_AI, hostedAiOn } from "../src/lib/hosted-ai";
import { hostedKey } from "../src/lib/hosted-keys";
import { presetFor } from "../src/lib/llm-providers";
import { givesAnswers } from "../src/lib/ai-probe";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { AI_CHECKS_ON_SALE } from "../src/lib/ai-check-packs";
import { aiCheckDailyLimit, aiCheckMonthlyLimit, monthKey, utcDay } from "../src/lib/plan-limits";
import { isInternalProject } from "../src/lib/internal-test";
import { renderNotice } from "../src/lib/email-templates";

const CHART_DAYS = 30;
const DAY_MS = 86_400_000;

/** Everything the Billing page's AI checks section shows, read from kept counters only so it loads at once. */
export const summary = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = await ctx.db.get(projectId);
    if (!identity || !project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    const now = Date.now();
    const planTier = projectPlanTier(project, now);
    const today = utcDay(now);
    const month = monthKey(new Date(now));
    const monthly = await ctx.db.query("aiCheckMonthlyUsage").withIndex("by_projectId_and_month", (q) => q.eq("projectId", projectId).eq("month", month)).unique();
    const freeToday = await ctx.db.query("aiCheckUsage").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).eq("day", today)).unique();
    const topups = await ctx.db.query("aiCheckTopups").withIndex("by_projectId_and_expiresAt", (q) => q.eq("projectId", projectId)).order("desc").take(50);
    const since = utcDay(now - (CHART_DAYS - 1) * DAY_MS);
    const rows = await ctx.db.query("aiCheckDaily").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).gte("day", since)).take(CHART_DAYS);
    const byDay = new Map(rows.map((row) => [row.day, row]));
    const days = Array.from({ length: CHART_DAYS }, (_, i) => {
      const day = utcDay(now - (CHART_DAYS - 1 - i) * DAY_MS);
      return { day, judge: byDay.get(day)?.judge ?? 0, tests: byDay.get(day)?.tests ?? 0 };
    });
    return {
      planTier,
      level: project.aiCheckLevel ?? 0,
      alerts: !project.aiCheckAlertsOff,
      monthlyLimit: aiCheckMonthlyLimit(planTier, project.aiCheckLevel),
      usedThisMonth: monthly?.used ?? 0,
      dailyLimit: aiCheckDailyLimit(planTier),
      usedToday: freeToday?.used ?? 0,
      aiOn: hostedAiOn(project),
      aiPaused: await budgetUsedUp(ctx, project, now),
      // Set while calls that time out or come back empty use a check, because no more can be given back.
      returnsPaused: !(await canGiveBack(ctx, project, now)),
      topupChecksLeft: topups.filter((topup) => topup.expiresAt > now).reduce((sum, topup) => sum + topup.remaining, 0),
      topups: topups.map(({ checks, remaining, createdAt, expiresAt }) => ({ checks, remaining, createdAt, expiresAt, expired: expiresAt <= now })),
      days,
    };
  },
});

/** The signed-in person's projects that have AI on Uncoil's key turned on: those of the open workspace, or else their own. */
export async function projectsWithHostedAi(ctx: QueryCtx, identity: { subject: string }) {
  const { orgId, org_id: oldOrgId } = identity as { orgId?: unknown; org_id?: unknown };
  const workspace = orgId ?? oldOrgId;
  const projects = typeof workspace === "string" && workspace
    ? await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", workspace)).order("desc").take(50)
    : await ctx.db.query("projects").withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", identity.subject)).order("desc").take(50);
  return projects.filter(hostedAiOn);
}

/** Ids of the caller's projects whose names the Assistant may send to the AI on Uncoil's key. A project with its own model connection sends nothing there. */
export const hostedAiProjects = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const ids: Id<"projects">[] = [];
    for (const { _id } of await projectsWithHostedAi(ctx, identity)) {
      if (!(await ctx.db.query("llmConnections").withIndex("by_projectId", (q) => q.eq("projectId", _id)).first())) ids.push(_id);
    }
    return ids;
  },
});

/** Whether AI on Uncoil's key is on for a project, whether the caller may change that, and the company behind the project's own key. Null without access. */
export const hostedAi = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const found = await readProject(ctx, projectId);
    // A self-hosted copy has no AI of Uncoil to turn on.
    if (!found || isSelfHosted()) return null;
    const connections = await ctx.db.query("llmConnections").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(20);
    const own = connections.find((connection) => connection.isDefault) ?? connections[0];
    return {
      on: hostedAiOn(found.project),
      canChange: roleCanChange(found.project, found.identity) && canAdminProject(found.project, found.identity),
      ownCompany: own ? (own.provider === "custom" ? own.label : presetFor(own.provider)?.label ?? own.label) : null,
    };
  },
});

/** Turns AI on Uncoil's key on or off for a project. `provider` is the AI the person was shown, so nobody agrees to another one. */
export const setHostedAi = mutation({
  args: { projectId: v.id("projects"), on: v.boolean(), provider: v.string() },
  handler: async (ctx, { projectId, on, provider }) => {
    const { identity } = await requireAdmin(ctx, projectId);
    if (on && provider !== HOSTED_AI.id) throw new ConvexError("The AI behind this has changed. Reload the page and read who gets the text before you turn it on.");
    await ctx.db.patch(projectId, { hostedAi: on ? { provider, by: identity.subject, at: Date.now() } : undefined });
    await recordAudit(ctx, projectId, identity, on ? "hosted_ai.on" : "hosted_ai.off", "project", on ? `Turned on Uncoil's AI (${HOSTED_AI.name}, ${HOSTED_AI.place})` : "Turned off Uncoil's AI");
  },
});

/** Whether AI judges on live runs get answers right now. They run here with this deployment's own key, so the web server can't tell from its key. */
export const judgesAnswer = action({
  args: { serverSecret: v.string() },
  handler: async (_ctx, { serverSecret }): Promise<boolean> => {
    requireServer(serverSecret);
    return givesAnswers(hostedKey("OPENAI_API_KEY"), DEFAULT_JUDGE_MODEL);
  },
});

/** Turns the AI check emails (80% used, all used) on or off for a project. Admins only. */
export const setAlerts = mutation({
  args: { projectId: v.id("projects"), alerts: v.boolean() },
  handler: async (ctx, { projectId, alerts }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = await ctx.db.get(projectId);
    if (!identity || !project || !canAdminProject(project, identity)) throw new Error("Project not found or admin access required");
    await ctx.db.patch(projectId, { aiCheckAlertsOff: !alerts });
  },
});

export const noticeTarget = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const project = await ctx.db.get(projectId);
    const ownerId = project ? await projectContact(ctx, project) : undefined;
    return project && ownerId && !project.aiCheckAlertsOff && !isInternalProject(project) ? { name: project.name, ownerId } : null;
  },
});

/** The AI check email: at 80% of the month's checks, or when they and all top-ups are used. */
export function aiCheckNoticeEmail(item: { name: string; projectId: string; kind: "warn" | "empty" }) {
  const origin = siteBase(process.env.SITE_URL);
  const url = `${origin}/dashboard/${item.projectId}/billing#ai-checks`;
  const headline = item.kind === "warn"
    ? `"${item.name}" has used 80% of this month's AI checks on Uncoil's model.`
    : `"${item.name}" has used all of this month's AI checks and top-ups, so AI checks are paused.`;
  const detail = `Nothing is billed after use. To keep checking, ${AI_CHECKS_ON_SALE ? "top up or raise the monthly level on the Billing page, or " : ""}add your own AI key for unlimited checks.`;
  return {
    subject: item.kind === "warn" ? `AI checks for "${item.name}" are at 80%` : `AI checks for "${item.name}" are paused`,
    text: `${headline}\n\n${detail}\n${url}\n\nYou can turn these emails off on the same page.`,
    html: renderNotice({
      heading: item.kind === "warn" ? "80% of your AI checks are used." : "AI checks are paused.",
      intro: headline,
      blocks: [{ meter: { label: "This month's AI checks", percent: item.kind === "warn" ? 80 : 100 } }, { text: detail }, { button: { label: "Open Billing", url } }],
      why: "You can turn these emails off on the Billing page.",
      origin,
    }),
  };
}

export const sendNotice = internalAction({
  args: { projectId: v.id("projects"), kind: v.union(v.literal("warn"), v.literal("empty")) },
  handler: async (ctx, { projectId, kind }) => {
    const target = await ctx.runQuery(internal.aiChecks.noticeTarget, { projectId });
    if (!target) return;
    const email = await ownerEmail(ctx, target.ownerId);
    if (!email) return;
    await sendEmail({ to: [email], ...aiCheckNoticeEmail({ name: target.name, projectId, kind }), idempotencyKey: `ai-checks-${kind}-${projectId}-${monthKey(new Date())}` });
  },
});
