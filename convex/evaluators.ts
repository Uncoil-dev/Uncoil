import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./functions";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { readableResults } from "./evaluationEngine";
import { roleCanChange } from "./memberRoles";
import { checkTrigger, judgeModel, MAX_CRITERIA_LENGTH } from "./autoScoring";
import { internal } from "./_generated/api";
import { addToFreeDay, budgetAccount, budgetRefusal, countDaily, fitsFreeDay, hasBoughtChecks, holdBudget, SITE_CHAT, type AiGrant } from "./freeAiBudget";
import { requireServer } from "./serverAuth";
import { aiCheckDailyLimit, aiCheckMonthlyLimit, BOUGHT_CHECK_MAX_USD, monthKey, utcDay, type FreeDailyUse } from "../src/lib/plan-limits";
import { labelVerdict } from "../src/lib/judge-agreement";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { hostedAiOn } from "../src/lib/hosted-ai";
import { projectsWithHostedAi } from "./aiChecks";

function orgId(identity: unknown) {
  const value = (identity as { orgId?: unknown; org_id?: unknown }).orgId ?? (identity as { org_id?: unknown }).org_id;
  return typeof value === "string" && value ? value : undefined;
}
function canAccess(project: Doc<"projects">, identity: { subject: string; tokenIdentifier: string }) {
  const id = orgId(identity);
  return Boolean(id && project.clerkOrgId === id) || project.clerkUserId === identity.subject;
}
async function requireProject(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Unauthorized");
  const project = await ctx.db.get(projectId);
  if (!project || !canAccess(project, identity)) throw new Error("Project not found or access denied");
  return { identity, project };
}

/** For changes to the checks themselves: viewers and annotators are refused. */
async function requireDeveloper(ctx: MutationCtx, projectId: Id<"projects">) {
  const found = await requireProject(ctx, projectId);
  if (!roleCanChange(found.project, found.identity)) throw new Error("Developer access required");
  return found;
}

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(projectId);
    if (!project || !canAccess(project, identity)) return [];
    return ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(100);
  },
});

export const create = mutation({
  args: { projectId: v.id("projects"), name: v.string(), type: v.union(v.literal("code"), v.literal("llm_judge")), criteria: v.string() },
  handler: async (ctx, args) => {
    const { identity } = await requireDeveloper(ctx, args.projectId);
    const name = args.name.trim();
    const criteria = args.criteria.trim();
    if (!name || !criteria) throw new Error("Evaluator name and criteria are required");
    const duplicate = await ctx.db.query("evaluators").withIndex("by_projectId_and_name", (q) => q.eq("projectId", args.projectId).eq("name", name)).first();
    if (duplicate) throw new Error("An evaluator with this name already exists");
    const now = Date.now();
    return ctx.db.insert("evaluators", { projectId: args.projectId, name, type: args.type, criteria, active: true, createdBy: identity.subject, createdAt: now, updatedAt: now });
  },
});

export const setActive = mutation({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators"), active: v.boolean() },
  handler: async (ctx, args) => {
    await requireDeveloper(ctx, args.projectId);
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) throw new Error("Evaluator not found");
    await ctx.db.patch(args.evaluatorId, { active: args.active, deactivatedAt: args.active ? undefined : Date.now(), updatedAt: Date.now() });
  },
});

export const get = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return null;
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId || !evaluator.active) return null;
    const latest = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").first();
    return { ...evaluator, template: latest?.config.template };
  },
});

const STATS_WINDOW = 50;

/** Every evaluator with its newest configuration and how its last runs went (up to 50 runs each). */
export const overview = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(projectId);
    if (!project || !canAccess(project, identity)) return [];
    const evaluators = await ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(100);
    return Promise.all(evaluators.map(async (evaluator) => {
      const version = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluator._id)).order("desc").first();
      const results = await ctx.db.query("evaluationResults").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluator._id)).order("desc").take(STATS_WINDOW);
      const passed = results.filter((result) => result.status === "passed").length;
      const failed = results.filter((result) => result.status === "failed").length;
      const errored = results.filter((result) => result.status === "error").length;
      const judged = passed + failed;
      const numbers = results.flatMap((result) => (typeof result.value === "number" && result.status !== "error" && result.status !== "skipped" ? [result.value] : []));
      return {
        evaluator,
        config: version ? { version: version.version, ...version.config } : null,
        stats: { runs: results.length, windowFull: results.length === STATS_WINDOW, passed, failed, errored, passRate: judged ? passed / judged : null, average: numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : null, lastRunAt: results[0]?.createdAt ?? null },
      };
    }));
  },
});

const FEEDBACK_SCORE_NAME = "feedback";

/** An AI judge's saved settings plus up to `limit` runs the person has already judged (reviewer labels Good or Bad, or a thumbs up or down), newest first. */
export const agreementSetup = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators"), limit: v.number() },
  handler: async (ctx, { projectId, evaluatorId, limit }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccess(project, identity)) return null;
    const evaluator = await ctx.db.get(evaluatorId);
    if (!evaluator || evaluator.projectId !== projectId) return null;
    const version = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluatorId)).order("desc").first();
    const cap = Math.max(1, Math.min(Math.floor(limit), 20));
    const runs = new Map<string, boolean>();
    const reviewed = await ctx.db.query("annotations").withIndex("by_projectId_and_status", (q) => q.eq("projectId", projectId).eq("status", "completed")).order("desc").take(200);
    for (const item of reviewed) {
      const verdict = labelVerdict(item.label);
      if (verdict !== null && !runs.has(item.traceId)) runs.set(item.traceId, verdict);
    }
    const scores = await ctx.db.query("scores").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(500);
    for (const score of scores) {
      if (score.name === FEEDBACK_SCORE_NAME && score.traceId && !score.spanId && typeof score.value === "boolean" && !runs.has(score.traceId)) runs.set(score.traceId, score.value);
    }
    return {
      evaluator: { name: evaluator.name, type: evaluator.type, criteria: evaluator.criteria },
      config: version ? { prompt: version.config.prompt, model: version.config.model, template: version.config.template } : null,
      runs: [...runs].slice(0, cap).map(([traceId, good]) => ({ traceId, good })),
    };
  },
});

/** The most recent runs of one evaluator, newest first. */
export const recentResults = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return [];
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) return [];
    return readableResults(ctx, await ctx.db.query("evaluationResults").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").take(30), identity);
  },
});

/**
 * Edits an evaluator. The kind (code rule or AI judge) stays fixed; everything else can change.
 * Each save writes a new version, so earlier results keep pointing at the settings that produced them.
 */
export const update = mutation({
  args: {
    projectId: v.id("projects"),
    evaluatorId: v.id("evaluators"),
    name: v.string(),
    criteria: v.string(),
    scoreType: v.union(v.literal("boolean"), v.literal("numeric")),
    model: v.optional(v.string()),
    sampleRate: v.number(),
    enabledOnline: v.boolean(),
    trigger: v.optional(v.object({ when: v.union(v.literal("every"), v.literal("failed"), v.literal("run_end")), modelContains: v.optional(v.string()), dailyLimit: v.optional(v.number()) })),
    template: v.optional(v.union(v.literal("groundedness"), v.literal("toxicity"), v.literal("pii"), v.literal("jailbreak"), v.literal("prompt_injection"), v.literal("policy"), v.literal("looks_wrong"))),
  },
  handler: async (ctx, args) => {
    await requireDeveloper(ctx, args.projectId);
    const triggerProblem = checkTrigger(args.trigger);
    if (triggerProblem) throw new Error(triggerProblem);
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) throw new Error("Evaluator not found");
    const name = args.name.trim();
    const criteria = args.criteria.trim();
    if (!name || !criteria) throw new Error("Evaluator name and criteria are required");
    if (name.length > 100) throw new Error("A name can be at most 100 characters");
    if (criteria.length > MAX_CRITERIA_LENGTH) throw new Error("The rule or rubric is too long");
    if (!Number.isFinite(args.sampleRate) || args.sampleRate < 0 || args.sampleRate > 1) throw new Error("Sample rate must be between 0 and 1");
    if (name !== evaluator.name) {
      const duplicate = await ctx.db.query("evaluators").withIndex("by_projectId_and_name", (q) => q.eq("projectId", args.projectId).eq("name", name)).first();
      if (duplicate) throw new Error("An evaluator with this name already exists");
    }
    const isJudge = evaluator.type === "llm_judge";
    if (isJudge && !judgeModel(args.model)) throw new Error("Pick one of the approved judge models");
    const latest = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").first();
    const now = Date.now();
    const scoreType = isJudge ? args.scoreType : "boolean";
    await ctx.db.patch(args.evaluatorId, { name, criteria, updatedAt: now });
    const version = (latest?.version ?? 0) + 1;
    await ctx.db.insert("evaluatorVersions", {
      projectId: args.projectId,
      evaluatorId: args.evaluatorId,
      version,
      config: {
        target: latest?.config.target ?? "trace",
        scoreType,
        prompt: isJudge ? criteria : undefined,
        model: isJudge ? args.model?.trim() : undefined,
        rule: isJudge ? undefined : criteria,
        categories: latest?.config.categories,
        minScore: isJudge && scoreType === "numeric" ? 0 : undefined,
        maxScore: isJudge && scoreType === "numeric" ? 1 : undefined,
        sampleRate: args.enabledOnline ? args.sampleRate : 0,
        enabledOnline: args.enabledOnline,
        trigger: args.enabledOnline ? args.trigger : undefined,
        template: isJudge ? args.template : undefined,
      },
      createdBy: (await ctx.auth.getUserIdentity())!.subject,
      createdAt: now,
    });
    return version;
  },
});

/** How many grades one evaluator has produced since the UTC day began; used to enforce each rule's daily cap. */
export const gradesToday = internalQuery({
  args: { evaluatorId: v.id("evaluators"), since: v.number(), limit: v.number() },
  handler: async (ctx, args) => {
    // Skipped checks graded nothing. Each status is read apart, so a day full of skipped rows is never read.
    const counts = await Promise.all((["passed", "failed", "error"] as const).map(async (status) => (await ctx.db.query("evaluationResults").withIndex("by_evaluatorId_and_status", (q) => q.eq("evaluatorId", args.evaluatorId).eq("status", status).gte("_creationTime", args.since)).take(args.limit)).length));
    return counts.reduce((sum, count) => sum + count, 0);
  },
});

/** Dedupe keys of this evaluator's grades at one version, so a past-runs backfill can skip steps it already graded. */
export const gradedKeys = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators"), version: v.number() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return [];
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) return [];
    const results = await ctx.db.query("evaluationResults").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").take(5000);
    return results.filter((result) => result.evaluatorVersion === args.version && result.dedupeKey).map((result) => result.dedupeKey as string);
  },
});

/** The evaluator's newest saved version number (0 when it has none). */
export const latestVersion = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return 0;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return 0;
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) return 0;
    const latest = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").first();
    return latest?.version ?? 0;
  },
});

/** The grade this evaluator version already gave this step, or null. */
export const gradeOf = internalQuery({
  args: { dedupeKey: v.string() },
  handler: async (ctx, args) => await ctx.db.query("evaluationResults").withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", args.dedupeKey)).first(),
});

/** One free check for today on Uncoil's key: inside the project's daily limit and the monthly budget. */
async function takeFreeCheck(ctx: MutationCtx, project: Doc<"projects">, limit: number, maxMicroUsd: number | null, now: number, use: FreeDailyUse | undefined, bought: boolean): Promise<AiGrant> {
  if (!(await fitsFreeDay(ctx, project, "used", 1, limit, now))) return { ok: false, reason: "checks" };
  const grant = await holdBudget(ctx, budgetAccount(project, now), maxMicroUsd, now, use && { project, use }, bought ? "bought" : "held");
  if (grant.ok) await addToFreeDay(ctx, project, "used", 1, now);
  return grant;
}

/** Takes one of a paid project's checks for this month: included with the plan plus its chosen level. */
async function takeMonthlyCheck(ctx: MutationCtx, projectId: Id<"projects">, limit: number, now: number) {
  const month = monthKey(new Date(now));
  const usage = await ctx.db.query("aiCheckMonthlyUsage").withIndex("by_projectId_and_month", (q) => q.eq("projectId", projectId).eq("month", month)).unique();
  const used = (usage?.used ?? 0) + 1;
  if (used > limit) return false;
  // Crossing 80% of the month's checks emails the owner once.
  const warn = used >= limit * 0.8 && !usage?.warnedAt80;
  if (usage) await ctx.db.patch(usage._id, { used, ...(warn ? { warnedAt80: true } : {}) });
  else await ctx.db.insert("aiCheckMonthlyUsage", { projectId, month, used, ...(warn ? { warnedAt80: true } : {}) });
  if (warn) await notifyOwner(ctx, projectId, "warn");
  return true;
}

/** Emails the owner about a paid project's AI checks once per month for a kind of notice. Off when they turned alerts off. */
async function notifyOwner(ctx: MutationCtx, projectId: Id<"projects">, kind: "warn" | "empty") {
  const project = await ctx.db.get(projectId);
  if (!project || project.aiCheckAlertsOff) return;
  await ctx.scheduler.runAfter(0, internal.aiChecks.sendNotice, { projectId, kind });
}

/** Marks the month as having run out of AI checks and tells the owner, once. */
async function noteEmpty(ctx: MutationCtx, projectId: Id<"projects">, now: number) {
  const month = monthKey(new Date(now));
  const usage = await ctx.db.query("aiCheckMonthlyUsage").withIndex("by_projectId_and_month", (q) => q.eq("projectId", projectId).eq("month", month)).unique();
  if (!usage || usage.warnedEmpty) return;
  await ctx.db.patch(usage._id, { warnedEmpty: true });
  await notifyOwner(ctx, projectId, "empty");
}

/** Spends one prepaid check from the top-up that expires soonest and returns that top-up. */
async function takeTopupCheck(ctx: MutationCtx, projectId: Id<"projects">, now: number) {
  const topups = ctx.db.query("aiCheckTopups").withIndex("by_projectId_and_expiresAt", (q) => q.eq("projectId", projectId).gt("expiresAt", now));
  for await (const topup of topups) {
    if (topup.remaining < 1) continue;
    await ctx.db.patch(topup._id, { remaining: topup.remaining - 1 });
    return topup._id;
  }
  return null;
}

/**
 * Takes one AI check on Uncoil's key that costs at most `maxMicroUsd`: the plan's own checks first, then prepaid top-ups.
 * Enterprise and unknown plans are not limited, except internal test projects, which get none. The check counts at once,
 * so calls at the same time cannot pass the limit together. With `settles` the caller reports how the call ended, and the hold remembers where to give the check back.
 * `hasSwitch` is false for a web server from before the AI switch, where nobody could turn it on.
 */
async function takeCheck(ctx: MutationCtx, projectId: Id<"projects">, kind: "judge" | "tests", maxMicroUsd: number | null, settles: boolean, use?: FreeDailyUse, hasSwitch = true): Promise<AiGrant> {
  const now = Date.now();
  const { grant, from } = await grantCheck(ctx, projectId, maxMicroUsd, now, use, hasSwitch);
  if (!grant.ok || !from) return grant;
  const day = utcDay(now);
  await countDaily(ctx, projectId, kind, 1, day);
  if (!settles) {
    // Nobody will report how this call ended, so what was set aside stays counted and the hold is not needed.
    await ctx.db.delete(grant.holdId);
    return grant;
  }
  const check = { projectId, day, kind, from };
  await ctx.db.patch(grant.holdId, { check });
  return grant;
}

/**
 * Why nothing of this project may go to the AI on Uncoil's key, or null. Asked before every call, because a project can
 * get its own connection while a long job runs.
 */
async function hostedAiClosed(ctx: QueryCtx, project: Doc<"projects">): Promise<"off" | "own" | null> {
  if (await ctx.db.query("llmConnections").withIndex("by_projectId", (q) => q.eq("projectId", project._id)).first()) return "own";
  return hostedAiOn(project) ? null : "off";
}

type CheckSource = NonNullable<Doc<"aiBudgetHolds">["check"]>["from"];

async function grantCheck(ctx: MutationCtx, projectId: Id<"projects">, askedMicroUsd: number | null, now: number, use: FreeDailyUse | undefined, hasSwitch: boolean): Promise<{ grant: AiGrant; from?: CheckSource }> {
  // A web server from before the switch lets people pick a model without a known price.
  const maxMicroUsd = askedMicroUsd ?? (hasSwitch ? null : UNMEASURED_CHECK_MICRO_USD);
  const project = await ctx.db.get(projectId);
  let refused: AiGrant = { ok: false, reason: "checks" };
  if (!project || project.isInternalTest) return { grant: refused };
  const closed = await hostedAiClosed(ctx, project);
  if (closed === "own" || (closed && hasSwitch)) return { grant: { ok: false, reason: closed } };
  const bought = (maxMicroUsd ?? 0) <= BOUGHT_CHECK_MAX_USD * 1_000_000 && await hasBoughtChecks(ctx, project, now);
  // Asked before any check is taken, so a used-up budget costs nobody a check. It never holds back a project that bought
  // checks. A web server from before the switch has no such budget for paid plans, so there it only holds back free checks.
  const reason = hasSwitch ? await budgetRefusal(ctx, budgetAccount(project, now), maxMicroUsd, now) : null;
  if (reason && !(bought && (reason === "budget" || reason === "account"))) return { grant: { ok: false, reason } };
  const tier = projectPlanTier(project, now);
  const daily = aiCheckDailyLimit(tier);
  const monthly = aiCheckMonthlyLimit(tier, project.aiCheckLevel);
  const paid = async (from: CheckSource) => ({ grant: await holdBudget(ctx, budgetAccount(project, now), maxMicroUsd, now, undefined, bought ? "bought" : hasSwitch ? "held" : "counted"), from });
  if (daily !== null) {
    const free = await takeFreeCheck(ctx, project, daily, maxMicroUsd, now, use, bought);
    if (free.ok) return { grant: free, from: "free" };
    refused = free;
  } else if (monthly === null) return paid("unlimited");
  else if (await takeMonthlyCheck(ctx, projectId, monthly, now)) return paid("month");
  const topup = await takeTopupCheck(ctx, projectId, now);
  if (topup) return paid(topup);
  if (monthly !== null) await noteEmpty(ctx, projectId, now);
  return { grant: refused };
}

const maxMicroUsd = v.union(v.number(), v.null());

/** Used by the online grader before each AI judge call. */
export const takeAiCheck = internalMutation({
  args: { projectId: v.id("projects"), maxMicroUsd, hasSwitch: v.boolean() },
  handler: async (ctx, args) => takeCheck(ctx, args.projectId, "judge", args.maxMicroUsd, true, undefined, args.hasSwitch),
});

/**
 * Why the signed-in person may not use AI on Uncoil's key, or null when they may: in the open project when it is on there,
 * and with no project open when it is on in at least one of theirs.
 */
async function hostedAiRefusal(ctx: QueryCtx, open: string | undefined): Promise<"off" | "own" | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return "off";
  if (!open) return (await projectsWithHostedAi(ctx, identity)).length > 0 ? null : "off";
  const projectId = ctx.db.normalizeId("projects", open);
  const project = projectId && await ctx.db.get(projectId);
  return project && canAccess(project, identity) ? hostedAiClosed(ctx, project) : "off";
}

/**
 * Used by the web server before every AI call on Uncoil's model key. The project must have turned that AI on. Only the
 * public website's assistant (`site`) reads no customer data and skips that.
 * With `check` the call takes one of the project's AI checks. Every call has to fit in the month's budget, on every plan.
 * With `daily` a Free project's call also has to fit in its daily cost limit for that use; the web server checks access to the project first.
 */
export const startAi = mutation({
  args: { serverSecret: v.string(), projectId: v.optional(v.string()), site: v.optional(v.boolean()), check: v.boolean(), daily: v.optional(v.union(v.literal("prompts"), v.literal("tests"))), maxMicroUsd },
  handler: async (ctx, args): Promise<AiGrant> => {
    requireServer(args.serverSecret);
    const projectId = args.projectId ? ctx.db.normalizeId("projects", args.projectId) : null;
    if (args.check) {
      if (!projectId) throw new Error("Project not found or access denied");
      await requireProject(ctx, projectId);
      return takeCheck(ctx, projectId, "tests", args.maxMicroUsd, true, args.daily);
    }
    const refused = args.site ? null : await hostedAiRefusal(ctx, args.projectId);
    if (refused) return { ok: false, reason: refused };
    const now = Date.now();
    const project = projectId && await ctx.db.get(projectId);
    if (!args.daily) {
      // Counts toward the owner of a project the caller can open, or else toward the caller. Only the public website's chat has no caller.
      const identity = await ctx.auth.getUserIdentity();
      const account = !identity ? SITE_CHAT : project && canAccess(project, identity) ? budgetAccount(project, now) : identity.subject;
      return holdBudget(ctx, account, args.maxMicroUsd, now);
    }
    if (!project) throw new Error("Project not found or access denied");
    return holdBudget(ctx, budgetAccount(project, now), args.maxMicroUsd, now, aiCheckDailyLimit(projectPlanTier(project, now)) === null ? undefined : { project, use: args.daily });
  },
});

/** What a check counts for in the budget when its caller does not say what it cost: about what one costs on the default model. */
const UNMEASURED_CHECK_MICRO_USD = 200;

/** For a web server from before `startAi`, which reports no cost: true when the project may make one more AI call. */
export const useAiCheck = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await requireProject(ctx, args.projectId);
    return (await takeCheck(ctx, args.projectId, "tests", UNMEASURED_CHECK_MICRO_USD, false, undefined, false)).ok;
  },
});
