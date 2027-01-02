import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, query, type MutationCtx } from "./functions";
import { sendEmail } from "./notify";
import { siteBase } from "./alertMessages";
import { isInternalProject } from "../src/lib/internal-test";
import { firstAgentRun } from "../src/lib/onboarding-runs";
import { maskAddressesIn } from "../src/lib/mask-address";
import { renderNotice } from "../src/lib/email-templates";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** A project that used to send data and has sent nothing for this long is flagged. */
export const SILENT_AFTER_MS = 24 * HOUR;
/** Stop flagging a silent project after this long; it is abandoned, not broken. */
export const SILENT_GIVE_UP_MS = 14 * DAY;
/** An evaluator switched off longer ago than this is a decision, not an accident. */
export const EVALUATOR_OFF_WINDOW_MS = 7 * DAY;

/** How long the notice about dropped feedback stays up after the last drop. */
export const FEEDBACK_DROPPED_SHOWN_MS = 7 * DAY;

export type SetupProblem = { kind: "export_failed" | "evaluator_off" | "no_data"; subject: string; message: string };

type Input = {
  automations: Pick<Doc<"automations">, "_id" | "name" | "active" | "lastStatus" | "lastError">[];
  evaluators: Pick<Doc<"evaluators">, "_id" | "name" | "active" | "deactivatedAt">[];
  /** Time of the newest run an agent sent, or undefined when the project never received one. */
  lastRunAt?: number;
  now: number;
};

/** Pure: what is broken right now for one project. */
export function findSetupProblems({ automations, evaluators, lastRunAt, now }: Input): SetupProblem[] {
  const problems: SetupProblem[] = [];
  for (const row of automations) {
    if (row.active && row.lastStatus === "failed") {
      problems.push({ kind: "export_failed", subject: row._id, message: `Sending to "${row.name}" is failing${row.lastError ? `: ${maskAddressesIn(row.lastError)}` : "."}` });
    }
  }
  for (const row of evaluators) {
    if (!row.active && row.deactivatedAt !== undefined && now - row.deactivatedAt <= EVALUATOR_OFF_WINDOW_MS) {
      problems.push({ kind: "evaluator_off", subject: row._id, message: `The evaluator "${row.name}" was switched off, so new runs are no longer scored by it.` });
    }
  }
  if (lastRunAt !== undefined) {
    const quiet = now - lastRunAt;
    if (quiet >= SILENT_AFTER_MS && quiet <= SILENT_GIVE_UP_MS) {
      problems.push({ kind: "no_data", subject: "", message: `No runs have arrived for ${Math.floor(quiet / HOUR)} hours, though this project used to send data.` });
    }
  }
  return problems;
}

/** Notices are stored by an hourly job, so a silence notice can outlive the silence. Drops it when the newest run is recent. */
export function withoutStaleSilence<T extends { kind: string }>(notices: T[], lastRunAt: number | undefined, now: number): T[] {
  if (lastRunAt === undefined || now - lastRunAt >= SILENT_AFTER_MS) return notices;
  return notices.filter((notice) => notice.kind !== "no_data");
}

type Fresh = { projectId: Id<"projects">; name: string; emailTo: string[]; message: string };

/** One page of projects: opens notices for new problems and closes the ones that went away. Returns the new ones to email. */
export const syncPage = internalMutation({
  args: { cursor: v.union(v.string(), v.null()), now: v.number() },
  handler: async (ctx, { cursor, now }): Promise<{ fresh: Fresh[]; continueCursor: string | null }> => {
    const page = await ctx.db.query("projects").paginate({ numItems: 25, cursor });
    const fresh: Fresh[] = [];
    for (const project of page.page) {
      if (isInternalProject(project)) continue;
      const [automations, evaluators, lastRun, open] = await Promise.all([
        ctx.db.query("automations").withIndex("by_projectId", (q) => q.eq("projectId", project._id)).take(100),
        ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", project._id)).take(100),
        firstAgentRun(ctx.db.query("agentRuns").withIndex("by_projectId_createdAt", (q) => q.eq("projectId", project._id)).order("desc")),
        ctx.db.query("setupNotices").withIndex("by_projectId", (q) => q.eq("projectId", project._id)).take(200),
      ]);
      const problems = findSetupProblems({ automations, evaluators, lastRunAt: lastRun?.createdAt ? Date.parse(lastRun.createdAt) : undefined, now });
      const key = (kind: string, subject: string) => `${kind}:${subject}`;
      const wanted = new Set(problems.map((p) => key(p.kind, p.subject)));
      for (const notice of open) {
        // Opened when feedback is dropped, not by this check, so it only runs out here.
        if (notice.kind === "feedback_dropped" && now - notice.createdAt < FEEDBACK_DROPPED_SHOWN_MS) continue;
        if (notice.resolvedAt === undefined && !wanted.has(key(notice.kind, notice.subject))) await ctx.db.patch(notice._id, { resolvedAt: now });
      }
      const known = new Set(open.filter((n) => n.resolvedAt === undefined).map((n) => key(n.kind, n.subject)));
      const emailTo = new Set<string>();
      for (const problem of problems) {
        if (known.has(key(problem.kind, problem.subject))) continue;
        await ctx.db.insert("setupNotices", { projectId: project._id, ...problem, createdAt: now });
        if (emailTo.size === 0) {
          const rules = await ctx.db.query("alertRules").withIndex("by_projectId", (q) => q.eq("projectId", project._id)).take(50);
          for (const rule of rules) for (const address of rule.emailTo) emailTo.add(address);
        }
        if (emailTo.size > 0) fresh.push({ projectId: project._id, name: project.name, emailTo: [...emailTo], message: problem.message });
      }
    }
    return { fresh, continueCursor: page.isDone ? null : page.continueCursor };
  },
});

/** Tells the project that feedback was dropped because its run never arrived. One notice stays open and names the latest run id. */
export async function noteDroppedFeedback(ctx: MutationCtx, projectId: Id<"projects">, traceId: string) {
  const message = `Feedback or a score was sent for run "${traceId}", but no run with that id arrived within a day, so it was dropped. Check that your code sends the id of the run.`;
  const open = await ctx.db.query("setupNotices")
    .withIndex("by_projectId_kind_subject", (q) => q.eq("projectId", projectId).eq("kind", "feedback_dropped").eq("subject", ""))
    .filter((q) => q.eq(q.field("resolvedAt"), undefined))
    .first();
  if (open) await ctx.db.patch(open._id, { message, createdAt: Date.now() });
  else await ctx.db.insert("setupNotices", { projectId, kind: "feedback_dropped", subject: "", message, createdAt: Date.now() });
}

const SITE = siteBase(process.env.SITE_URL);

export function setupBrokeEmail(item: { name: string; projectId: string; message: string }) {
  const url = `${SITE}/dashboard/${item.projectId}`;
  return {
    subject: `Your Uncoil setup for "${item.name}" needs a look`,
    text: `${item.message}\n\nOpen your project: ${url}`,
    html: renderNotice({
      heading: "Your setup needs a look.",
      intro: item.message,
      blocks: [{ button: { label: "Open your project", url } }],
      why: `You get this because your address is on an alert rule in "${item.name}".`,
      origin: SITE,
    }),
  };
}

/** Hourly: refreshes setup notices for every project and emails the project's existing alert addresses about new ones. */
export const checkAll = internalAction({
  args: {},
  handler: async (ctx) => {
    let cursor: string | null = null;
    const now = Date.now();
    do {
      const result: { fresh: Fresh[]; continueCursor: string | null } = await ctx.runMutation(internal.setupHealth.syncPage, { cursor, now });
      for (const item of result.fresh) {
        try {
          await sendEmail({ to: item.emailTo, ...setupBrokeEmail(item), idempotencyKey: `setup-broke-${item.projectId}-${item.message.length}-${now}` });
        } catch (error) {
          console.error("[setup-health] email failed", item.projectId, error);
        }
      }
      cursor = result.continueCursor;
    } while (cursor);
  },
});

/** Open notices for a project, newest first. */
export const openForProject = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const rows = await ctx.db.query("setupNotices").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(50);
    return rows.filter((row) => row.resolvedAt === undefined);
  },
});

/** What the dashboard shows: the project's open notices, for members of the project only. */
export const listOpen = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(projectId);
    const org = (identity as { orgId?: unknown; org_id?: unknown }).orgId ?? (identity as { org_id?: unknown }).org_id;
    const allowed = project && (project.clerkUserId === identity.subject || (typeof org === "string" && project.clerkOrgId === org));
    if (!allowed) return [];
    const rows = await ctx.db.query("setupNotices").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(50);
    const open = rows.filter((row) => row.resolvedAt === undefined);
    const lastRun = open.some((row) => row.kind === "no_data")
      ? await firstAgentRun(ctx.db.query("agentRuns").withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId)).order("desc"))
      : null;
    const lastRunAt = lastRun ? Date.parse(lastRun.lastSpanAt ?? lastRun.createdAt ?? lastRun.startedAt) : undefined;
    return withoutStaleSilence(open, Number.isNaN(lastRunAt) ? undefined : lastRunAt, Date.now()).map(({ _id, kind, message, createdAt }) => ({ _id, kind, message: maskAddressesIn(message), createdAt }));
  },
});
