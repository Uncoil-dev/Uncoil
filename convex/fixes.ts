import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { keyAllows, type ApiKeyAction } from "./apiKeyAccess";

/**
 * Fix notes: a short note saying how a failure was fixed, stored under the failure's fingerprint so the
 * same cause can be recognised later. Functions take the API key's hash, which only the server can
 * compute, so callers only ever see and write their own project's notes.
 */
export const MAX_NOTE = 500;
const MAX_FIELD = 200;
const MAX_LISTED = 20;
/** Most notes a project may store. Past this, new notes are refused. */
export const MAX_PER_PROJECT = 2000;
/** Most notes kept per fingerprint. Saving another drops the oldest. */
export const MAX_PER_FINGERPRINT = 20;

async function projectFor(ctx: QueryCtx, apiKeyHash: string, action: ApiKeyAction) {
  const project = await ctx.db.query("projects").withIndex("by_apiKeyHash", (q) => q.eq("apiKeyHash", apiKeyHash)).unique();
  return project && keyAllows(project, action, Date.now()) ? project : null;
}

function clean(value: string | undefined, label: string, max: number) {
  const text = value?.trim();
  if (text && text.length > max) throw new Error(`${label} is too long (max ${max} characters).`);
  return text || undefined;
}

/** Saves a note under a fingerprint. Returns null for an unknown or paused key. */
export const add = mutation({
  args: { apiKeyHash: v.string(), fingerprint: v.string(), note: v.string(), runId: v.optional(v.string()), release: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const project = await projectFor(ctx, args.apiKeyHash, "manage");
    if (!project) return null;
    const fingerprint = clean(args.fingerprint, "fingerprint", MAX_FIELD);
    const note = clean(args.note, "note", MAX_NOTE);
    if (!fingerprint) throw new Error("A fingerprint is required.");
    if (!note) throw new Error("A note is required.");
    const createdAt = Date.now();
    const runId = clean(args.runId, "runId", MAX_FIELD);
    const release = clean(args.release, "release", MAX_FIELD);
    const sameFingerprint = await ctx.db.query("fixes")
      .withIndex("by_projectId_and_fingerprint", (q) => q.eq("projectId", project._id).eq("fingerprint", fingerprint))
      .order("desc")
      .take(MAX_PER_FINGERPRINT);
    if (sameFingerprint.length < MAX_PER_FINGERPRINT) {
      const stored = await ctx.db.query("fixes").withIndex("by_projectId_and_fingerprint", (q) => q.eq("projectId", project._id)).take(MAX_PER_PROJECT);
      if (stored.length >= MAX_PER_PROJECT) throw new Error(`Fix note limit reached (${MAX_PER_PROJECT} per project).`);
    } else {
      // Room is made by dropping the oldest notes for this fingerprint, so the newest MAX_PER_FINGERPRINT stay.
      for (const old of sameFingerprint.slice(MAX_PER_FINGERPRINT - 1)) await ctx.db.delete(old._id);
    }
    const id = await ctx.db.insert("fixes", { projectId: project._id, fingerprint, note, runId, release, createdAt });
    return { id: String(id), fingerprint, note, runId, release, createdAt };
  },
});

/** The newest notes for a fingerprint, most recent first. Returns null for an unknown or paused key. */
export const listByFingerprint = query({
  args: { apiKeyHash: v.string(), fingerprint: v.string() },
  handler: async (ctx, { apiKeyHash, fingerprint }) => {
    const project = await projectFor(ctx, apiKeyHash, "read");
    if (!project) return null;
    const rows = await ctx.db.query("fixes")
      .withIndex("by_projectId_and_fingerprint", (q) => q.eq("projectId", project._id).eq("fingerprint", fingerprint.trim()))
      .order("desc")
      .take(MAX_LISTED);
    return rows.map((row) => ({ id: String(row._id), fingerprint: row.fingerprint, note: row.note, runId: row.runId, release: row.release, createdAt: row.createdAt }));
  },
});
