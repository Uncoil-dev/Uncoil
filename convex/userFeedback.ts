import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { validSurveyAnswers } from "../src/lib/signup-survey";

const MAX_COMMENT = 500;

async function signedIn(ctx: MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Sign in first");
  const row = await ctx.db.query("userFeedback").withIndex("by_userId", (q) => q.eq("userId", identity.subject)).first();
  return { identity, row };
}

/** Upserts the caller's row with the given fields. */
async function save(ctx: MutationCtx, fields: Record<string, unknown>) {
  const { identity, row } = await signedIn(ctx);
  const now = Date.now();
  if (row) {
    await ctx.db.patch(row._id, { ...fields, updatedAt: now });
    return row._id;
  }
  return await ctx.db.insert("userFeedback", {
    userId: identity.subject,
    email: identity.email?.toLowerCase(),
    name: identity.name ?? undefined,
    surveySkips: 0,
    ...fields,
    updatedAt: now,
  });
}

/** What the dashboard needs to decide whether to ask. Null before the first answer, skip or fix. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const row = await ctx.db.query("userFeedback").withIndex("by_userId", (q) => q.eq("userId", identity.subject)).first();
    if (!row) return null;
    return { surveyStatus: row.surveyStatus ?? null, surveySkips: row.surveySkips, firstFixAt: row.firstFixAt ?? null, fixRatedAt: row.fixRatedAt ?? null };
  },
});

export const answerSurvey = mutation({
  args: { heardFrom: v.string(), building: v.string(), teamSize: v.string() },
  handler: async (ctx, args) => {
    if (!validSurveyAnswers(args)) throw new Error("Pick one answer per question");
    const { row } = await signedIn(ctx);
    if (row?.surveyStatus === "answered") return row._id;
    return await save(ctx, { ...args, surveyStatus: "answered", surveyAt: Date.now() });
  },
});

export const skipSurvey = mutation({
  args: {},
  handler: async (ctx) => {
    const { row } = await signedIn(ctx);
    if (row?.surveyStatus === "answered") return row._id;
    return await save(ctx, { surveyStatus: "skipped", surveySkips: (row?.surveySkips ?? 0) + 1 });
  },
});

/** Records the first time the person sent a failed step to their coding agent. Later calls change nothing. */
export const markFirstFix = mutation({
  args: {},
  handler: async (ctx) => {
    const { row } = await signedIn(ctx);
    if (row?.firstFixAt) return row._id;
    return await save(ctx, { firstFixAt: Date.now() });
  },
});

/** The one-time "Did that help?" answer. The first rating stays; a comment can follow it once. */
export const rateFix = mutation({
  args: { helped: v.boolean(), comment: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { row } = await signedIn(ctx);
    const comment = args.comment?.trim().slice(0, MAX_COMMENT) || undefined;
    if (row?.fixRatedAt) {
      if (comment && !row.fixComment) await ctx.db.patch(row._id, { fixComment: comment, updatedAt: Date.now() });
      return row._id;
    }
    return await save(ctx, { fixHelped: args.helped, fixComment: comment, fixRatedAt: Date.now(), firstFixAt: row?.firstFixAt ?? Date.now() });
  },
});
