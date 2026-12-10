import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { escapeHtml, sendEmail } from "./notify";

// More than this many requests from one sender (hashed IP) in the window is treated as spam.
const SOURCE_LIMIT = 5;
const SOURCE_WINDOW_MS = 60 * 60 * 1000;

const status = v.union(v.literal("new"), v.literal("contacted"), v.literal("qualified"), v.literal("converted"), v.literal("closed"));

export const submit = mutation({
  args: {
    name: v.string(), email: v.string(), company: v.optional(v.string()), intent: v.string(),
    role: v.optional(v.string()), useCase: v.optional(v.string()), stack: v.optional(v.string()),
    message: v.optional(v.string()), preferredTime: v.optional(v.string()), marketingConsent: v.boolean(),
    sourcePath: v.string(), campaign: v.optional(v.string()),
    dedupeKey: v.optional(v.string()),
    sourceKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (args.dedupeKey) {
      const existing = await ctx.db.query("leadIdempotency").withIndex("by_key", (q) => q.eq("key", args.dedupeKey!)).unique();
      if (existing && Date.now() - existing.createdAt < 10 * 60 * 1000) return existing.leadId;
    }
    if (args.sourceKey) {
      const recent = await ctx.db.query("leadSubmissions").withIndex("by_sourceKey", (q) => q.eq("sourceKey", args.sourceKey).gt("createdAt", Date.now() - SOURCE_WINDOW_MS)).take(SOURCE_LIMIT);
      if (recent.length >= SOURCE_LIMIT) throw new ConvexError("Too many requests");
    }
    const leadId = await ctx.db.insert("leadSubmissions", { ...args, status: "new", internalEmailStatus: "pending", acknowledgementEmailStatus: "pending", createdAt: Date.now() });
    if (args.dedupeKey) await ctx.db.insert("leadIdempotency", { key: args.dedupeKey, leadId, createdAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.leads.deliver, { leadId });
    return leadId;
  },
});

function isLeadAdmin(identity: { email?: string | null; subject: string }) {
  const emails = ((process.env.UNCOIL_LIBRARY_ADMIN_EMAILS ?? process.env.TRACIFY_LIBRARY_ADMIN_EMAILS) ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const ids = ((process.env.UNCOIL_ADMIN_USER_IDS ?? process.env.TRACIFY_ADMIN_USER_IDS) ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return ids.includes(identity.subject) || (!!identity.email && emails.includes(identity.email.toLowerCase()));
}

export const list = query({
  args: { status: v.optional(status) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !isLeadAdmin(identity)) throw new Error("Admin access required");
    const rows = args.status
      ? await ctx.db.query("leadSubmissions").withIndex("by_status", (q) => q.eq("status", args.status!)).order("desc").take(100)
      : await ctx.db.query("leadSubmissions").withIndex("by_createdAt").order("desc").take(100);
    return rows;
  },
});

export const updateStatus = mutation({
  args: { leadId: v.id("leadSubmissions"), status, assignedTo: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !isLeadAdmin(identity)) throw new Error("Admin access required");
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new Error("Lead not found");
    await ctx.db.patch(args.leadId, { status: args.status, assignedTo: args.assignedTo?.trim() || undefined });
  },
});

export const addNote = mutation({
  args: { leadId: v.id("leadSubmissions"), body: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !isLeadAdmin(identity)) throw new Error("Admin access required");
    const body = args.body.trim();
    if (!body || body.length > 4000) throw new Error("Note must contain 1-4000 characters");
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new Error("Lead not found");
    return ctx.db.insert("leadNotes", { leadId: args.leadId, author: identity.email ?? identity.subject, body, createdAt: Date.now() });
  },
});

export const getForDelivery = internalQuery({
  args: { leadId: v.id("leadSubmissions") },
  handler: (ctx, args) => ctx.db.get(args.leadId),
});

export const recordDelivery = internalMutation({
  args: {
    leadId: v.id("leadSubmissions"),
    internalEmailStatus: v.union(v.literal("sent"), v.literal("failed")),
    acknowledgementEmailStatus: v.union(v.literal("pending"), v.literal("sent"), v.literal("failed")),
    emailError: v.optional(v.string()),
  },
  handler: async (ctx, { leadId, ...delivery }) => { await ctx.db.patch(leadId, delivery); },
});

const FIELDS = [["Name", "name"], ["Email", "email"], ["Company", "company"], ["Role", "role"], ["What their agent does", "useCase"], ["Stack", "stack"], ["Preferred time", "preferredTime"], ["Page", "sourcePath"], ["Campaign", "campaign"]] as const;

/** Emails every new lead to the founder's inbox (reply goes straight to the visitor), plus a receipt when they opted in. */
export const deliver = internalAction({
  args: { leadId: v.id("leadSubmissions") },
  handler: async (ctx, { leadId }) => {
    const lead = await ctx.runQuery(internal.leads.getForDelivery, { leadId });
    if (!lead) return;
    const rows = FIELDS.flatMap(([label, key]) => (lead[key] ? [[label, String(lead[key])] as const] : []));
    const message = lead.message ?? "";
    const owner = await sendEmail({
      to: [process.env.LEADS_TO_EMAIL || "kb@uncoil.dev"],
      replyTo: lead.email,
      subject: `[Uncoil lead] ${lead.name}${lead.company ? ` (${lead.company})` : ""}: ${lead.intent}`,
      text: `${rows.map(([l, x]) => `${l}: ${x}`).join("\n")}\n\n${message}`,
      html: `<table>${rows.map(([l, x]) => `<tr><td><strong>${escapeHtml(l)}</strong></td><td>${escapeHtml(x)}</td></tr>`).join("")}</table><p>${escapeHtml(message).replaceAll("\n", "<br>")}</p>`,
      idempotencyKey: `lead-${leadId}`,
    });
    let ack: "pending" | "sent" | "failed" = "pending";
    if (lead.marketingConsent && lead.intent !== "newsletter") {
      const result = await sendEmail({ to: [lead.email], subject: "We received your Uncoil request", text: "Thanks, we received your request and usually reply within one business day.", html: "<p>Thanks, we received your request and usually reply within one business day.</p>", idempotencyKey: `lead-ack-${leadId}` });
      ack = result.ok ? "sent" : "failed";
    }
    const emailError = !owner.ok ? owner.error : ack === "failed" ? "Receipt email failed" : undefined;
    await ctx.runMutation(internal.leads.recordDelivery, { leadId, internalEmailStatus: owner.ok ? "sent" : "failed", acknowledgementEmailStatus: ack, emailError: emailError?.slice(0, 200) });
  },
});

export const listNotes = query({
  args: { leadId: v.id("leadSubmissions") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !isLeadAdmin(identity)) throw new Error("Admin access required");
    return ctx.db.query("leadNotes").withIndex("by_leadId", (q) => q.eq("leadId", args.leadId)).order("desc").take(50);
  },
});
