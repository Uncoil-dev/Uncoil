import { v } from "convex/values";
import { mutation, query } from "./functions";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { keyAllows } from "./apiKeyAccess";
import { roleCanChange } from "./memberRoles";
import { projectForKeyHash } from "./projectApiKeys";

const MAX_ITEMS_SHOWN = 500;
const MAX_TEXT = 20_000;
/** Rows and bytes read for one page of a set. A row can be large, and one query may read 16 MB. */
const KEY_PAGE = { numItems: 50, maximumBytesRead: 4_000_000 };

function orgId(identity: unknown) {
  const value = (identity as { orgId?: unknown; org_id?: unknown }).orgId ?? (identity as { org_id?: unknown }).org_id;
  return typeof value === "string" && value ? value : undefined;
}
function canAccess(project: Doc<"projects">, identity: { subject: string; tokenIdentifier: string }) {
  const id = orgId(identity);
  return Boolean(id && project.clerkOrgId === id) || project.clerkUserId === identity.subject;
}
function canAccessDataset(dataset: Doc<"datasets">, identity: { subject: string }) {
  return dataset.access !== "restricted" || dataset.createdBy === identity.subject || Boolean(dataset.allowedUserIds?.includes(identity.subject));
}
async function requireDatasetItem(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">, itemId: Id<"datasetItems">, change = false) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Unauthorized");
  const project = await ctx.db.get(projectId);
  if (!project || !canAccess(project, identity)) throw new Error("Project not found or access denied");
  if (change && !roleCanChange(project, identity)) throw new Error("Developer access required");
  const item = await ctx.db.get(itemId);
  const dataset = item ? await ctx.db.get(item.datasetId) : null;
  if (!item || item.projectId !== projectId || !dataset || !canAccessDataset(dataset, identity)) throw new Error("Dataset item not found");
  return { item, dataset };
}

/** Every dataset the caller may open, with how many items it holds (counted up to 1,000) and how many experiments used it. */
export const overview = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(projectId);
    if (!project || !canAccess(project, identity)) return [];
    const datasets = await ctx.db.query("datasets").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(100);
    const visible = datasets.filter((dataset) => canAccessDataset(dataset, identity));
    return Promise.all(visible.map(async (dataset) => {
      const items = await ctx.db.query("datasetItems").withIndex("by_datasetId", (q) => q.eq("datasetId", dataset._id)).take(1001);
      const experiments = await ctx.db.query("experiments").withIndex("by_datasetId", (q) => q.eq("datasetId", dataset._id)).take(101);
      return { dataset, itemCount: Math.min(items.length, 1000), countCapped: items.length > 1000, withExpected: items.slice(0, 1000).filter((item) => item.expectedOutput).length, fromTraces: items.slice(0, 1000).filter((item) => item.traceId).length, experimentCount: Math.min(experiments.length, 100) };
    }));
  },
});

/** The rows of one dataset, oldest first, up to 500. */
export const items = query({
  args: { projectId: v.id("projects"), datasetId: v.id("datasets") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return null;
    const dataset = await ctx.db.get(args.datasetId);
    if (!dataset || dataset.projectId !== args.projectId || !canAccessDataset(dataset, identity)) return null;
    const rows = await ctx.db.query("datasetItems").withIndex("by_datasetId", (q) => q.eq("datasetId", args.datasetId)).order("asc").take(MAX_ITEMS_SHOWN + 1);
    return { rows: rows.slice(0, MAX_ITEMS_SHOWN), more: rows.length > MAX_ITEMS_SHOWN };
  },
});

/**
 * One page of a set's rows for an API key, oldest first. Takes the key's hash, which only the server can compute.
 * A key stands for no person, so restricted sets stay closed: null for those, for an unknown name and for a key that may not read.
 */
export const readWithKey = query({
  args: { apiKeyHash: v.string(), name: v.string(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { apiKeyHash, name, cursor }) => {
    const project = await projectForKeyHash(ctx, apiKeyHash);
    if (!project || !keyAllows(project, "read", Date.now())) return null;
    const dataset = await ctx.db.query("datasets").withIndex("by_projectId_and_name", (q) => q.eq("projectId", project._id).eq("name", name)).first();
    if (!dataset || dataset.access === "restricted") return null;
    const { page, isDone, continueCursor } = await ctx.db.query("datasetItems").withIndex("by_datasetId", (q) => q.eq("datasetId", dataset._id)).order("asc").paginate({ ...KEY_PAGE, cursor });
    return { name: dataset.name, version: dataset.version ?? 1, rows: page.map((row) => ({ id: String(row._id), input: row.input, expectedOutput: row.expectedOutput, traceId: row.traceId })), nextCursor: isDone ? null : continueCursor };
  },
});

/** Edits one row. Every change counts as a new dataset version, so experiments can tell which rows they saw. */
export const updateItem = mutation({
  args: { projectId: v.id("projects"), itemId: v.id("datasetItems"), input: v.string(), expectedOutput: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { item, dataset } = await requireDatasetItem(ctx, args.projectId, args.itemId, true);
    const input = args.input.trim();
    const expectedOutput = args.expectedOutput?.trim() || undefined;
    if (!input) throw new Error("A row needs an input");
    if (input.length > MAX_TEXT || (expectedOutput?.length ?? 0) > MAX_TEXT) throw new Error("A row can hold up to 20,000 characters per column");
    if (input === item.input && expectedOutput === item.expectedOutput) return;
    await ctx.db.patch(args.itemId, { input, expectedOutput });
    await ctx.db.patch(dataset._id, { updatedAt: Date.now(), version: (dataset.version ?? 1) + 1 });
  },
});

export const deleteItem = mutation({
  args: { projectId: v.id("projects"), itemId: v.id("datasetItems") },
  handler: async (ctx, args) => {
    const { item, dataset } = await requireDatasetItem(ctx, args.projectId, args.itemId, true);
    await ctx.db.delete(item._id);
    await ctx.db.patch(dataset._id, { updatedAt: Date.now(), version: (dataset.version ?? 1) + 1 });
  },
});
