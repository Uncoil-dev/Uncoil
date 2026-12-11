import type { MutationCtx, QueryCtx } from "./_generated/server";
import { components } from "./_generated/api";
import { isAllowedAdminEmail } from "./adminAccess";

// The one backend rule every admin query and admin change goes through.
// More admins can come from the owner-set UNCOIL_LIBRARY_ADMIN_EMAILS and UNCOIL_ADMIN_USER_IDS lists.

export type AuthUser = { id?: string; _id?: string; name: string; email: string; emailVerified: boolean; createdAt: number };

function list(name: string) {
  return ((process.env[name] ?? process.env[name.replace("UNCOIL_", "TRACIFY_")]) ?? "").split(",").map((x) => x.trim()).filter(Boolean);
}

/** The caller's email when they are on the allowlist AND their account email is verified, else null. */
export async function adminAccountEmail(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const email = identity.email?.toLowerCase();
  const allowed = list("UNCOIL_ADMIN_USER_IDS").includes(identity.subject) || isAllowedAdminEmail(email, list("UNCOIL_LIBRARY_ADMIN_EMAILS"));
  if (!allowed || !email) return null;
  const account = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "user",
    where: [{ field: "email", value: email }],
  })) as AuthUser | null;
  if (!account || account.emailVerified !== true) return null;
  return email;
}

/** True when this sign-in passed the admin authenticator code in the last 12 hours. */
export async function passedAdminCode(ctx: QueryCtx | MutationCtx, email: string) {
  const identity = await ctx.auth.getUserIdentity();
  const sessionId = typeof identity?.sessionId === "string" ? identity.sessionId : null;
  if (!sessionId) return false;
  const stepUp = await ctx.db.query("adminStepUps").withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId)).unique();
  return !!stepUp && stepUp.email === email && stepUp.expiresAt > Date.now();
}

/** Allowlisted, verified email and the admin code passed in this sign-in. Admin data needs all three. */
export async function adminEmail(ctx: QueryCtx | MutationCtx) {
  const email = await adminAccountEmail(ctx);
  return email && (await passedAdminCode(ctx, email)) ? email : null;
}

/** For the code screen itself: an admin account that may not have passed the code yet. */
export async function requireAdminAccount(ctx: QueryCtx | MutationCtx) {
  const email = await adminAccountEmail(ctx);
  if (!email) throw new Error("Admin access required");
  return { email };
}

export async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const { email } = await requireAdminAccount(ctx);
  if (!(await passedAdminCode(ctx, email))) throw new Error("Admin code required");
  return { email };
}

type AdminChange = { action: string; targetType: string; targetId: string; summary: string; before?: unknown; after?: unknown };

function snapshot(value: unknown) {
  if (value === undefined) return undefined;
  const text = JSON.stringify(value);
  return text.length > 2000 ? `${text.slice(0, 2000)}…` : text;
}

/**
 * Runs one admin change: checks the caller is an admin, makes the change, then records who did what
 * in the append-only admin audit log. Every admin write goes through here.
 */
export async function adminChange<T>(ctx: MutationCtx, change: AdminChange, run: (admin: { email: string }) => Promise<T>): Promise<T> {
  const admin = await requireAdmin(ctx);
  const result = await run(admin);
  await ctx.db.insert("adminAuditLog", {
    actorEmail: admin.email,
    action: change.action,
    targetType: change.targetType,
    targetId: change.targetId,
    summary: change.summary.slice(0, 300),
    before: snapshot(change.before),
    after: snapshot(change.after),
    createdAt: Date.now(),
  });
  return result;
}
