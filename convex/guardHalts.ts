import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./functions";
import { keyAllows, type ApiKeyAction } from "./apiKeyAccess";
import { redactComment } from "../src/lib/comment-redaction";
import { projectPlanTier } from "../src/lib/past-due-grace";
import type { Doc, Id } from "./_generated/dataModel";
import { canAccessProject } from "./alerts";
import { roleCanChange } from "./memberRoles";
import { recordAudit } from "./settingsAccess";

/**
 * Kill switch flags for the SDK's Spend Guard. A halt stops matching runs and stays until it is cleared:
 * scope "run" matches one run id, "agent" every run of that agent name, "project" every run in the project.
 * Functions take the API key's hash, which only the server can compute, so callers act on their own project.
 */
const scope = v.union(v.literal("run"), v.literal("agent"), v.literal("project"));
const MAX_TARGET = 200;
const MAX_REASON = 500;

async function projectFor(ctx: QueryCtx, apiKeyHash: string, action: ApiKeyAction) {
  const project = await ctx.db.query("projects").withIndex("by_apiKeyHash", (q) => q.eq("apiKeyHash", apiKeyHash)).unique();
  return project && keyAllows(project, action, Date.now()) ? project : null;
}

function targetFor(kind: "run" | "agent" | "project", target: string | undefined) {
  const value = kind === "project" ? "" : (target ?? "").trim();
  if (kind !== "project" && !value) throw new Error(`A ${kind} halt needs a target.`);
  if (value.length > MAX_TARGET) throw new Error("The target is too long.");
  return value;
}

type Actor = Parameters<typeof recordAudit>[2];
/** The audit log's actor for a change made with the project's API key. A key has no person attached to it. */
const API_KEY: Actor = { subject: "api_key" };
const STOPPED = { run: "one run", agent: "one agent", project: "every run" };

/** Writes a stop or its lifting to the audit log. Run ids, agent names and reasons are the customer's own text and stay out. */
async function auditHalt(ctx: MutationCtx, projectId: Id<"projects">, actor: Actor, kind: keyof typeof STOPPED, on: boolean) {
  await recordAudit(ctx, projectId, actor, on ? "stop_switch.on" : "stop_switch.off", "stop_switch", `Stop switch turned ${on ? "on" : "off"} for ${STOPPED[kind]}`);
}

/** Saves the project's cost cap per run, or removes it, and writes the change to the audit log. */
async function saveCap(ctx: MutationCtx, project: Doc<"projects">, actor: Actor, maxCostUsd: number | undefined) {
  const before = project.guardMaxCostUsd;
  await ctx.db.patch(project._id, { guardMaxCostUsd: maxCostUsd });
  if (before === maxCostUsd) return;
  const summary = maxCostUsd === undefined ? `Cost cap per run removed (was $${before})` : `Cost cap per run set to $${maxCostUsd} (was ${before === undefined ? "not set" : `$${before}`})`;
  await recordAudit(ctx, project._id, actor, maxCostUsd === undefined ? "cost_cap.removed" : "cost_cap.set", "cost_cap", summary);
}

/** The halt that applies to a run, checked run, then agent, then project. `halt` is null when the run may go on; `maxCostUsd` is the project cost cap per run, or null when none is set. The result is null for an unknown key. */
export const check = query({
  args: { apiKeyHash: v.string(), runId: v.optional(v.string()), agent: v.optional(v.string()) },
  handler: async (ctx, { apiKeyHash, runId, agent }) => {
    const project = await projectFor(ctx, apiKeyHash, "runtime");
    if (!project) return null;
    const maxCostUsd = project.guardMaxCostUsd ?? null;
    const lookups: ["run" | "agent" | "project", string | undefined][] = [["run", runId], ["agent", agent], ["project", ""]];
    for (const [kind, target] of lookups) {
      if (target === undefined || (kind !== "project" && !target)) continue;
      const halt = await ctx.db.query("guardHalts")
        .withIndex("by_projectId_and_scope_and_target", (q) => q.eq("projectId", project._id).eq("scope", kind).eq("target", target))
        .first();
      if (halt) return { halt: { scope: halt.scope, target: halt.target, reason: halt.reason, createdAt: halt.createdAt }, maxCostUsd };
    }
    return { halt: null, maxCostUsd };
  },
});

/**
 * Turn the kill switch on for a run, an agent or the whole project. Setting it twice keeps one flag.
 * The remote kill switch is part of the paid plans; a Free project gets `upgradeRequired` and nothing is set.
 * Checking and clearing stay open to every plan, so a project that moves back to Free can still lift a halt.
 */
export const set = mutation({
  args: { apiKeyHash: v.string(), scope, target: v.optional(v.string()), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const project = await projectFor(ctx, args.apiKeyHash, "manage");
    if (!project) return null;
    if (projectPlanTier(project, Date.now()) === "free") return { upgradeRequired: true as const };
    const target = targetFor(args.scope, args.target);
    const reason = redactComment((args.reason ?? "").trim(), project).slice(0, MAX_REASON) || "Stopped by kill switch.";
    const existing = await ctx.db.query("guardHalts")
      .withIndex("by_projectId_and_scope_and_target", (q) => q.eq("projectId", project._id).eq("scope", args.scope).eq("target", target))
      .first();
    if (existing) await ctx.db.patch(existing._id, { reason });
    else {
      await ctx.db.insert("guardHalts", { projectId: project._id, scope: args.scope, target, reason, createdAt: Date.now() });
      await auditHalt(ctx, project._id, API_KEY, args.scope, true);
    }
    return { scope: args.scope, target, reason };
  },
});

/** Turn the kill switch off again, so new runs may start. Runs it already stopped stay stopped. */
export const clear = mutation({
  args: { apiKeyHash: v.string(), scope, target: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const project = await projectFor(ctx, args.apiKeyHash, "manage");
    if (!project) return null;
    const target = targetFor(args.scope, args.target);
    const halts = await ctx.db.query("guardHalts")
      .withIndex("by_projectId_and_scope_and_target", (q) => q.eq("projectId", project._id).eq("scope", args.scope).eq("target", target))
      .take(10);
    for (const halt of halts) await ctx.db.delete(halt._id);
    if (halts.length > 0) await auditHalt(ctx, project._id, API_KEY, args.scope, false);
    return { cleared: halts.length };
  },
});

/**
 * Set the project-wide cost cap per run that guarded runs fetch and apply next to their own limit (the lower one wins).
 * `null` removes it. Like the kill switch, setting a cap is part of the paid plans; removing one stays open to every plan.
 */
export const setCap = mutation({
  args: { apiKeyHash: v.string(), maxCostUsd: v.union(v.number(), v.null()) },
  handler: async (ctx, { apiKeyHash, maxCostUsd }) => {
    const project = await projectFor(ctx, apiKeyHash, "manage");
    if (!project) return null;
    if (maxCostUsd === null) {
      await saveCap(ctx, project, API_KEY, undefined);
      return { maxCostUsd: null };
    }
    if (!(Number.isFinite(maxCostUsd) && maxCostUsd > 0)) throw new Error("The cap must be a number above 0.");
    // A bought plan still counts here after a missed payment. A self-hosted copy has no bought plan, but caps are included there.
    if ((project.planTier ?? "free") === "free" && projectPlanTier(project, Date.now()) === "free") return { upgradeRequired: true as const };
    await saveCap(ctx, project, API_KEY, maxCostUsd);
    return { maxCostUsd };
  },
});

/** The signed-in member's project; `change` also needs a role that may change it. */
async function memberProject(ctx: QueryCtx, projectId: Id<"projects">, change: boolean) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Authentication required");
  const project = await ctx.db.get(projectId);
  if (!project || !canAccessProject(project, identity)) throw new Error("Project not found");
  if (change && !roleCanChange(project, identity)) throw new Error("Developer access required");
  return { identity, project };
}

/** Settings > Spend guard: the project's cost cap, whether the plan allows turning things on, and every halt in force. */
export const forProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const { project } = await memberProject(ctx, projectId, false);
    const halts = await ctx.db.query("guardHalts").withIndex("by_projectId_and_scope_and_target", (q) => q.eq("projectId", projectId)).take(100);
    return {
      maxCostUsd: project.guardMaxCostUsd ?? null,
      paid: projectPlanTier(project, Date.now()) !== "free",
      halts: halts.map(({ scope, target, reason, createdAt }) => ({ scope, target, reason, createdAt })),
    };
  },
});

/** Stop every guarded run in the project from the dashboard, the same flag as the SDK's project kill switch. */
export const stopProject = mutation({
  args: { projectId: v.id("projects"), reason: v.optional(v.string()) },
  handler: async (ctx, { projectId, reason }) => {
    const { identity, project } = await memberProject(ctx, projectId, true);
    if (projectPlanTier(project, Date.now()) === "free") return { upgradeRequired: true as const };
    const text = (reason ?? "").trim().slice(0, MAX_REASON) || "Stopped from Settings.";
    const existing = await ctx.db.query("guardHalts").withIndex("by_projectId_and_scope_and_target", (q) => q.eq("projectId", projectId).eq("scope", "project").eq("target", "")).first();
    if (existing) await ctx.db.patch(existing._id, { reason: text });
    else {
      await ctx.db.insert("guardHalts", { projectId, scope: "project", target: "", reason: text, createdAt: Date.now() });
      await auditHalt(ctx, projectId, identity, "project", true);
    }
    return { stopped: true as const };
  },
});

/** Lift one halt from the dashboard; open to every plan. */
export const clearHalt = mutation({
  args: { projectId: v.id("projects"), scope, target: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { identity } = await memberProject(ctx, args.projectId, true);
    const target = targetFor(args.scope, args.target);
    const halts = await ctx.db.query("guardHalts").withIndex("by_projectId_and_scope_and_target", (q) => q.eq("projectId", args.projectId).eq("scope", args.scope).eq("target", target)).take(10);
    for (const halt of halts) await ctx.db.delete(halt._id);
    if (halts.length > 0) await auditHalt(ctx, args.projectId, identity, args.scope, false);
    return { cleared: halts.length };
  },
});

/** Set or remove the project-wide cost cap per run from the dashboard; same rules as `setCap`. */
export const setProjectCap = mutation({
  args: { projectId: v.id("projects"), maxCostUsd: v.union(v.number(), v.null()) },
  handler: async (ctx, { projectId, maxCostUsd }) => {
    const { identity, project } = await memberProject(ctx, projectId, true);
    if (maxCostUsd === null) {
      await saveCap(ctx, project, identity, undefined);
      return { maxCostUsd: null };
    }
    if (!(Number.isFinite(maxCostUsd) && maxCostUsd > 0)) throw new Error("The cap must be a number above 0.");
    if (projectPlanTier(project, Date.now()) === "free") return { upgradeRequired: true as const };
    await saveCap(ctx, project, identity, maxCostUsd);
    return { maxCostUsd };
  },
});
