import { uncoilOnly } from "../src/lib/self-hosted";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./functions";
import { escapeHtml, sendEmail } from "./notify";
import { adminChange, requireAdmin } from "./adminGuard";
import { inboxRows } from "../src/lib/browser-lead";
import { leadInputError } from "../src/lib/lead-input";
import { isReservedTestEmail, looksLikeSpam } from "./leadSpam";
import { addNewsletterContact } from "./newsletterList";

// More than this many requests from one sender (hashed IP) in the window is treated as spam.
const SOURCE_LIMIT = 5;
const SOURCE_WINDOW_MS = 60 * 60 * 1000;
// submit is callable without the web route, so email volume has a hard ceiling: past this many
// leads an hour, new ones are still stored but no longer emailed.
const EMAILS_PER_HOUR = 20;

const status = v.union(v.literal("new"), v.literal("contacted"), v.literal("qualified"), v.literal("converted"), v.literal("closed"), v.literal("spam"));

export const submit = mutation({
  args: {
    name: v.string(), email: v.string(), company: v.optional(v.string()), intent: v.string(),
    role: v.optional(v.string()), useCase: v.optional(v.string()), stack: v.optional(v.string()),
    message: v.optional(v.string()), preferredTime: v.optional(v.string()), marketingConsent: v.boolean(),
    sourcePath: v.string(), campaign: v.optional(v.string()),
    dedupeKey: v.optional(v.string()),
    sourceKey: v.optional(v.string()),
  },
  handler: async (ctx, input) => {
    // The web route trims and checks this too, but this function can be called without it. The limits are for trimmed text.
    const args = Object.fromEntries(Object.entries(input).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value])) as typeof input;
    const problem = leadInputError(args);
    if (problem || (args.dedupeKey ?? "").length > 64 || (args.sourceKey ?? "").length > 64) throw new ConvexError(problem ?? "Invalid request");
    if (args.dedupeKey) {
      const existing = await ctx.db.query("leadIdempotency").withIndex("by_key", (q) => q.eq("key", args.dedupeKey!)).unique();
      if (existing && Date.now() - existing.createdAt < 10 * 60 * 1000) return existing.leadId;
    }
    if (args.sourceKey) {
      const recent = await ctx.db.query("leadSubmissions").withIndex("by_sourceKey", (q) => q.eq("sourceKey", args.sourceKey).gt("createdAt", Date.now() - SOURCE_WINDOW_MS)).take(SOURCE_LIMIT);
      if (recent.length >= SOURCE_LIMIT) throw new ConvexError("Too many requests");
    }
    const testLead = isReservedTestEmail(args.email);
    const leadId = await ctx.db.insert("leadSubmissions", { ...args, status: "new", internalEmailStatus: testLead ? "skipped" : "pending", acknowledgementEmailStatus: "pending", createdAt: Date.now() });
    if (args.dedupeKey) await ctx.db.insert("leadIdempotency", { key: args.dedupeKey, leadId, createdAt: Date.now() });
    const lastHour = await ctx.db.query("leadSubmissions").withIndex("by_createdAt", (q) => q.gt("createdAt", Date.now() - SOURCE_WINDOW_MS)).take(EMAILS_PER_HOUR + 1);
    if (!testLead && lastHour.length <= EMAILS_PER_HOUR) await ctx.scheduler.runAfter(0, internal.leads.deliver, { leadId });
    return leadId;
  },
});

export const list = query({
  args: { status: v.optional(status) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const source = args.status
      ? ctx.db.query("leadSubmissions").withIndex("by_status", (q) => q.eq("status", args.status!)).order("desc")
      : ctx.db.query("leadSubmissions").withIndex("by_createdAt").order("desc");
    const rows = await inboxRows(source, 100);
    return rows.map((row) => ({ ...row, spamLikely: looksLikeSpam(row) }));
  },
});

export const updateStatus = mutation({
  args: { leadId: v.id("leadSubmissions"), status, assignedTo: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new Error("Lead not found");
    const next = { status: args.status, assignedTo: args.assignedTo?.trim() || undefined };
    await adminChange(ctx, {
      action: "lead.update", targetType: "lead", targetId: args.leadId,
      summary: `${lead.email}: ${lead.status} -> ${next.status}`,
      before: { status: lead.status, assignedTo: lead.assignedTo }, after: next,
    }, () => ctx.db.patch(args.leadId, next));
  },
});

export const addNote = mutation({
  args: { leadId: v.id("leadSubmissions"), body: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const body = args.body.trim();
    if (!body || body.length > 4000) throw new Error("Note must contain 1-4000 characters");
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new Error("Lead not found");
    return adminChange(ctx, { action: "lead.note", targetType: "lead", targetId: args.leadId, summary: `Note on ${lead.email}` },
      (admin) => ctx.db.insert("leadNotes", { leadId: args.leadId, author: admin.email, body, createdAt: Date.now() }));
  },
});

export const getForDelivery = internalQuery({
  args: { leadId: v.id("leadSubmissions") },
  handler: (ctx, args) => ctx.db.get(args.leadId),
});

export const recordDelivery = internalMutation({
  args: { leadId: v.id("leadSubmissions"), internalEmailStatus: v.union(v.literal("sent"), v.literal("failed")), emailError: v.optional(v.string()) },
  handler: async (ctx, { leadId, ...delivery }) => { await ctx.db.patch(leadId, delivery); },
});

const FIELDS = [["Name", "name"], ["Email", "email"], ["Company", "company"], ["Role", "role"], ["What their agent does", "useCase"], ["Stack", "stack"], ["Preferred time", "preferredTime"], ["Page", "sourcePath"], ["Campaign", "campaign"]] as const;

/**
 * Emails a new lead to the team inbox, with replies going straight to the visitor.
 * Nothing is sent to the visitor's address: submit is public, so that would let anyone mail any address through us.
 */
export const deliver = internalAction({
  args: { leadId: v.id("leadSubmissions") },
  handler: async (ctx, { leadId }) => {
    const lead = await ctx.runQuery(internal.leads.getForDelivery, { leadId });
    if (!lead) return;
    const rows = FIELDS.flatMap(([label, key]) => (lead[key] ? [[label, String(lead[key])] as const] : []));
    const message = lead.message ?? "";
    const inbox = process.env.LEADS_TO_EMAIL || uncoilOnly("kb@uncoil.dev");
    const result = !inbox ? { ok: false, error: "LEADS_TO_EMAIL is not set" } : await sendEmail({
      to: [inbox],
      replyTo: lead.email,
      subject: `[Uncoil lead] ${lead.name}${lead.company ? ` (${lead.company})` : ""}: ${lead.intent}`,
      text: `${rows.map(([l, x]) => `${l}: ${x}`).join("\n")}\n\n${message}`,
      html: `<table>${rows.map(([l, x]) => `<tr><td><strong>${escapeHtml(l)}</strong></td><td>${escapeHtml(x)}</td></tr>`).join("")}</table><p>${escapeHtml(message).replaceAll("\n", "<br>")}</p>`,
      idempotencyKey: `lead-${leadId}`,
    });
    if (lead.intent === "newsletter" && lead.marketingConsent && !looksLikeSpam(lead)) await addNewsletterContact(lead.email);
    await ctx.runMutation(internal.leads.recordDelivery, { leadId, internalEmailStatus: result.ok ? "sent" : "failed", emailError: result.error?.slice(0, 200) });
  },
});

export const listNotes = query({
  args: { leadId: v.id("leadSubmissions") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    return ctx.db.query("leadNotes").withIndex("by_leadId", (q) => q.eq("leadId", args.leadId)).order("desc").take(50);
  },
});
