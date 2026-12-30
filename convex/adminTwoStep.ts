import { v } from "convex/values";
import { action, internalMutation, internalQuery, query } from "./functions";
import { internal } from "./_generated/api";
import { requireAdminAccount } from "./adminGuard";
import { mailboxOf } from "../src/lib/mailbox";
import { base32Decode, base32Encode, otpauthUrl, verifyTotp } from "./adminTotp";

// Admin two-step check: an authenticator-app code on top of sign-in, whatever the sign-in method
// (Google sign-in skips Better Auth's own second factor, so the admin keeps its own).

const STEP_UP_MS = 12 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

export const status = query({
  args: {},
  handler: async (ctx) => {
    const { email } = await requireAdminAccount(ctx);
    const identity = await ctx.auth.getUserIdentity();
    const row = await ctx.db.query("adminTwoStep").withIndex("by_email", (q) => q.eq("email", mailboxOf(email))).unique();
    const sessionId = typeof identity?.sessionId === "string" ? identity.sessionId : null;
    const stepUp = sessionId ? await ctx.db.query("adminStepUps").withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId)).unique() : null;
    return { enrolled: !!row?.confirmedAt, passedUntil: stepUp && stepUp.email === email ? stepUp.expiresAt : null };
  },
});

export const caller = internalQuery({
  args: {},
  handler: async (ctx) => {
    const { email } = await requireAdminAccount(ctx);
    const identity = await ctx.auth.getUserIdentity();
    const row = await ctx.db.query("adminTwoStep").withIndex("by_email", (q) => q.eq("email", mailboxOf(email))).unique();
    return { email, sessionId: typeof identity?.sessionId === "string" ? identity.sessionId : null, row };
  },
});

export const saveSetup = internalMutation({
  args: { email: v.string(), secret: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("adminTwoStep").withIndex("by_email", (q) => q.eq("email", mailboxOf(args.email))).unique();
    if (row?.confirmedAt) throw new Error("Two-step is already set up");
    if (row) await ctx.db.delete(row._id);
    await ctx.db.insert("adminTwoStep", { email: mailboxOf(args.email), secret: args.secret, failures: 0, createdAt: Date.now() });
  },
});

export const recordAttempt = internalMutation({
  args: { email: v.string(), sessionId: v.string(), ok: v.boolean() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("adminTwoStep").withIndex("by_email", (q) => q.eq("email", mailboxOf(args.email))).unique();
    if (!row) return;
    const now = Date.now();
    if (!args.ok) {
      const failures = row.failures + 1;
      await ctx.db.patch(row._id, failures >= MAX_FAILURES ? { failures: 0, lockedUntil: now + LOCK_MS } : { failures });
      return;
    }
    await ctx.db.patch(row._id, { failures: 0, lockedUntil: undefined, confirmedAt: row.confirmedAt ?? now });
    const stepUp = await ctx.db.query("adminStepUps").withIndex("by_sessionId", (q) => q.eq("sessionId", args.sessionId)).unique();
    if (stepUp) await ctx.db.patch(stepUp._id, { email: args.email, expiresAt: now + STEP_UP_MS });
    else await ctx.db.insert("adminStepUps", { email: args.email, sessionId: args.sessionId, expiresAt: now + STEP_UP_MS });
    await ctx.db.insert("adminAuditLog", {
      actorEmail: args.email, action: row.confirmedAt ? "admin.twoStep.pass" : "admin.twoStep.setup",
      targetType: "admin", targetId: args.email, summary: row.confirmedAt ? "Passed the admin code" : "Set up the admin code", createdAt: now,
    });
  },
});

/** Starts setup: returns a new setup key once. Refused once setup is confirmed. */
export const startSetup = action({
  args: {},
  handler: async (ctx): Promise<{ secret: string; url: string }> => {
    const { email, row } = await ctx.runQuery(internal.adminTwoStep.caller, {});
    if (row?.confirmedAt) throw new Error("Two-step is already set up");
    const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
    await ctx.runMutation(internal.adminTwoStep.saveSetup, { email, secret });
    return { secret, url: otpauthUrl(secret, email) };
  },
});

/** Checks a code. A right code confirms setup (first time) and opens admin for this session for 12 hours. */
export const verify = action({
  args: { code: v.string() },
  handler: async (ctx, args): Promise<{ ok: boolean; reason?: "locked" | "not_set_up" | "wrong_code" }> => {
    const { email, sessionId, row } = await ctx.runQuery(internal.adminTwoStep.caller, {});
    if (!row || !sessionId) return { ok: false, reason: "not_set_up" };
    if (row.lockedUntil && row.lockedUntil > Date.now()) return { ok: false, reason: "locked" };
    const ok = await verifyTotp(base32Decode(row.secret), args.code.replace(/\s/g, ""), Date.now());
    await ctx.runMutation(internal.adminTwoStep.recordAttempt, { email, sessionId, ok });
    return ok ? { ok } : { ok, reason: "wrong_code" };
  },
});
