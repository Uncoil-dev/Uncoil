import { effectiveRetentionDays, planRetentionDays } from "../src/lib/retention";
import { DEFAULT_REDACTION_RULES } from "../src/lib/redaction";
import { maxProjects, projectLimitMessage, workspaceProjectLimitMessage } from "../src/lib/free-plan-limits";
import { workspaceCreator } from "./membership";
import { adoptProjectSubscription, billingAccountFor, creatorPlan, ownedProjects, planProjects, projectOwner, projectPayer, refreshWorkspacePlan, subscriptionsToStop, workspacePlanFor } from "./billingAccounts";
import { projectSlugBase } from "../src/lib/project-slug";
import { ConvexError, v } from "convex/values";
import { api, components, internal } from "./_generated/api";
import { INTERNAL_TEST_SENDS_NOTHING, isInternalProject } from "../src/lib/internal-test";
import { action, mutation, query } from "./functions";
import { membership } from "./membership";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { roleCanChange } from "./memberRoles";
import { historyPlanTier } from "../src/lib/held-history";
import { TIER_RANK, coveringPlan, effectivePlanTier, projectPlanTier } from "../src/lib/past-due-grace";
import { hubWindowStart, startOfUtcMonth, summarizeHubRuns, unknownCostSteps } from "../src/lib/hub-summary";
import { isMasked, maskAddress, refuseMasked } from "../src/lib/mask-address";
import { API_KEY_EXPIRY_DAYS, apiKeyScopeValidator, keyAllows, type ApiKeyScope } from "./apiKeyAccess";
import { projectContact } from "./ownerEmail";
import { cleanKeyName, keyLabel, lastKeyUse, MAX_EXTRA_KEYS, projectForKeyHash, recordKeyUse } from "./projectApiKeys";

type DeploymentRegion = "eu" | "us";

function deploymentRegion(): DeploymentRegion {
  const value = (process.env.UNCOIL_REGION ?? process.env.TRACIFY_REGION)?.trim().toLowerCase();
  if (value === "us") return "us";
  return "eu";
}

function apiKeyPrefix() {
  return `uncoil_sk_live_${deploymentRegion()}_`;
}

/** A fresh plaintext API key. Exported so terminal sign-in can make the key in an action, where encrypting it is allowed. */
export function newPlaintextApiKey() {
  return `${apiKeyPrefix()}${randomHex(16)}`;
}

function getHmacSecret() {
  const secret = (process.env.UNCOIL_API_KEY_HASH_SECRET ?? process.env.TRACIFY_API_KEY_HASH_SECRET);
  if (!secret) {
    throw new Error(
      "UNCOIL_API_KEY_HASH_SECRET is not set. Set it in Convex before creating API keys.",
    );
  }
  return secret;
}

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function hmacSha256(value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(getHmacSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return toHex(signature);
}

function randomHex(bytes = 16) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return toHex(values.buffer);
}

function getOrgId(identity: unknown) {
  const orgId = (identity as { orgId?: unknown; org_id?: unknown }).orgId ??
    (identity as { org_id?: unknown }).org_id;
  return typeof orgId === "string" && orgId.length > 0
    ? orgId
    : undefined;
}

function getOrgRole(identity: unknown) {
  const role = (identity as { orgRole?: unknown; org_role?: unknown }).orgRole ??
    (identity as { org_role?: unknown }).org_role;
  return typeof role === "string" ? role : undefined;
}

function isAdmin(identity: { subject: string; tokenIdentifier: string }) {
  const adminIds = ((process.env.UNCOIL_ADMIN_USER_IDS ?? process.env.TRACIFY_ADMIN_USER_IDS) ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return adminIds.includes(identity.subject);
}

export function canAccessProject(
  project: Doc<"projects">,
  identity: { subject: string; tokenIdentifier: string },
) {
  const clerkOrgId = getOrgId(identity);
  if (clerkOrgId && project.clerkOrgId === clerkOrgId) return true;
  return project.clerkUserId === identity.subject;
}

export function canAdminProject(
  project: Doc<"projects">,
  identity: { subject: string; tokenIdentifier: string },
) {
  if (isAdmin(identity)) return true;
  if (project.clerkUserId === identity.subject) return true;

  const clerkOrgId = getOrgId(identity);
  const orgRole = getOrgRole(identity);
  return (
    Boolean(clerkOrgId && project.clerkOrgId === clerkOrgId) &&
    (orgRole === "owner" || orgRole === "admin" || orgRole === "org:admin")
  );
}

/**
 * Who may lock retention and change it while locked: an organization admin for an organization's project,
 * the owner for a personal one, and site admins. A project creator who is a plain member is not enough.
 */
export function canLockRetention(
  project: Doc<"projects">,
  identity: { subject: string; tokenIdentifier: string },
) {
  if (isAdmin(identity)) return true;
  if (!project.clerkOrgId) return project.clerkUserId === identity.subject;
  const orgRole = getOrgRole(identity);
  return getOrgId(identity) === project.clerkOrgId && (orgRole === "owner" || orgRole === "admin" || orgRole === "org:admin");
}

export function validateSlackWebhookUrl(value: string | undefined) {
  if (!value) return undefined;
  refuseMasked(value);

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Slack webhook must be a valid Slack webhook URL");
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "hooks.slack.com" ||
    !parsed.pathname.startsWith("/services/")
  ) {
    throw new Error("Slack webhook must be a valid Slack webhook URL");
  }

  return value;
}

export function validateTeamsWebhookUrl(value: string | undefined) {
  if (!value) return undefined;
  refuseMasked(value);

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Teams webhook must be a valid Microsoft Teams webhook URL");
  }

  const isTeamsConnector = parsed.hostname.endsWith(".webhook.office.com");
  const isPowerAutomate = parsed.hostname.endsWith(".logic.azure.com");
  if (parsed.protocol !== "https:" || !(isTeamsConnector || isPowerAutomate)) {
    throw new Error("Teams webhook must be a valid Microsoft Teams webhook URL");
  }

  return value;
}

/** Accepts only Discord's own webhook host over https, so alert text is never posted to another server. */
export function validateDiscordWebhookUrl(value: string | undefined) {
  if (!value) return undefined;
  refuseMasked(value);
  const error = "Discord webhook must be a valid Discord webhook URL";

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(error);
  }

  const hosts = ["discord.com", "discordapp.com", "canary.discord.com", "ptb.discord.com"];
  if (
    parsed.protocol !== "https:" ||
    !hosts.includes(parsed.hostname) ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    !parsed.pathname.startsWith("/api/webhooks/")
  ) {
    throw new Error(error);
  }

  return value;
}

function validateProjectSettings(args: {
  name?: string;
  clientName?: string;
  reportNotes?: string;
  costThresholdUsd?: number;
  maxDurationSeconds?: number;
  maxStallMinutes?: number;
  slackWebhookUrl?: string;
  teamsWebhookUrl?: string;
  discordWebhookUrl?: string;
  redactionEnabled?: boolean;
  redactionRules?: string[];
  retentionDays?: number;
  experimentRetentionDays?: number | null;
  runtimePolicy?: {
    enforcementMode?: "observe" | "enforce";
    maxCostPerRun?: number;
    maxCostPerDay?: number;
    maxCostPerUserPerDay?: number;
    fallbackChain?: string[];
    retryPolicy?: {
      maxAttempts: number;
      backoffMs: number;
      backoffMultiplier: number;
      retryableErrors: string[];
    };
    latencyBudgetMs?: number;
  };
}) {
  if (args.name !== undefined && args.name.trim().length === 0) {
    throw new Error("Project name is required");
  }
  for (const rule of args.redactionRules ?? []) {
    if (!(DEFAULT_REDACTION_RULES as readonly string[]).includes(rule)) {
      throw new Error(`Unknown redaction rule: ${rule}`);
    }
  }
  if (args.name !== undefined && args.name.trim().length > 100) {
    throw new Error("Project name must be 100 characters or fewer");
  }
  if (args.clientName !== undefined && args.clientName.trim().length > 100) {
    throw new Error("Client name must be 100 characters or fewer");
  }
  if (args.reportNotes !== undefined && args.reportNotes.trim().length > 1000) {
    throw new Error("Report notes must be 1000 characters or fewer");
  }
  if (
    args.costThresholdUsd !== undefined &&
    (!Number.isFinite(args.costThresholdUsd) || args.costThresholdUsd < 0)
  ) {
    throw new Error("Cost threshold must be a non-negative number");
  }
  if (args.retentionDays !== undefined && (!Number.isInteger(args.retentionDays) || args.retentionDays < 1 || args.retentionDays > 3650)) {
    throw new Error("Retention must be between 1 and 3650 days");
  }
  const experimentDays = args.experimentRetentionDays;
  if (experimentDays !== undefined && experimentDays !== null && (!Number.isInteger(experimentDays) || experimentDays < 1 || experimentDays > 3650)) {
    throw new Error("Experiment retention must be between 1 and 3650 days");
  }
  if (
    args.maxDurationSeconds !== undefined &&
    (!Number.isInteger(args.maxDurationSeconds) || args.maxDurationSeconds <= 0)
  ) {
    throw new Error("Duration threshold must be a positive integer");
  }
  if (
    args.maxStallMinutes !== undefined &&
    (!Number.isInteger(args.maxStallMinutes) || args.maxStallMinutes <= 0)
  ) {
    throw new Error("Stall threshold must be a positive integer");
  }

  return {
    name: args.name?.trim(),
    clientName: args.clientName?.trim() || undefined,
    reportNotes: args.reportNotes?.trim() || undefined,
    costThresholdUsd: args.costThresholdUsd,
    maxDurationSeconds: args.maxDurationSeconds,
    maxStallMinutes: args.maxStallMinutes,
    slackWebhookUrl: validateSlackWebhookUrl(args.slackWebhookUrl),
    teamsWebhookUrl: validateTeamsWebhookUrl(args.teamsWebhookUrl),
    discordWebhookUrl: validateDiscordWebhookUrl(args.discordWebhookUrl),
    redactionEnabled: args.redactionEnabled,
    redactionRules: args.redactionRules?.slice(0, 20),
    retentionDays: args.retentionDays,
    // null clears the window, which keeps experiments again.
    experimentRetentionDays: experimentDays ?? undefined,
    runtimePolicy: args.runtimePolicy ? validateRuntimePolicy(args.runtimePolicy) : undefined,
  };
}

function validateRuntimePolicy(policy: {
  enforcementMode?: "observe" | "enforce";
  maxCostPerRun?: number;
  maxCostPerDay?: number;
  maxCostPerUserPerDay?: number;
  fallbackChain?: string[];
  retryPolicy?: {
    maxAttempts: number;
    backoffMs: number;
    backoffMultiplier: number;
    retryableErrors: string[];
  };
  latencyBudgetMs?: number;
}) {
  const enforcementMode = policy.enforcementMode ?? "observe";

  if (policy.maxCostPerRun !== undefined) {
    if (!Number.isFinite(policy.maxCostPerRun) || policy.maxCostPerRun <= 0) {
      throw new Error("maxCostPerRun must be a positive number");
    }
  }
  if (policy.maxCostPerDay !== undefined) {
    if (!Number.isFinite(policy.maxCostPerDay) || policy.maxCostPerDay <= 0) {
      throw new Error("maxCostPerDay must be a positive number");
    }
  }
  if (policy.maxCostPerUserPerDay !== undefined) {
    if (!Number.isFinite(policy.maxCostPerUserPerDay) || policy.maxCostPerUserPerDay <= 0) {
      throw new Error("maxCostPerUserPerDay must be a positive number");
    }
  }
  if (policy.latencyBudgetMs !== undefined) {
    if (!Number.isInteger(policy.latencyBudgetMs) || policy.latencyBudgetMs <= 0) {
      throw new Error("latencyBudgetMs must be a positive integer");
    }
  }
  if (policy.fallbackChain) {
    if (!Array.isArray(policy.fallbackChain) || policy.fallbackChain.length === 0) {
      throw new Error("fallbackChain must be a non-empty array of model IDs");
    }
    for (const model of policy.fallbackChain) {
      if (typeof model !== "string" || model.trim().length === 0) {
        throw new Error("Each model in fallbackChain must be a non-empty string");
      }
    }
  }
  if (policy.retryPolicy) {
    const rp = policy.retryPolicy;
    if (!Number.isInteger(rp.maxAttempts) || rp.maxAttempts < 0 || rp.maxAttempts > 10) {
      throw new Error("retryPolicy.maxAttempts must be an integer between 0 and 10");
    }
    if (!Number.isFinite(rp.backoffMs) || rp.backoffMs < 0) {
      throw new Error("retryPolicy.backoffMs must be a non-negative number");
    }
    if (!Number.isFinite(rp.backoffMultiplier) || rp.backoffMultiplier < 1) {
      throw new Error("retryPolicy.backoffMultiplier must be >= 1");
    }
    if (!Array.isArray(rp.retryableErrors)) {
      throw new Error("retryPolicy.retryableErrors must be an array");
    }
  }

  return {
    enforcementMode,
    maxCostPerRun: policy.maxCostPerRun,
    maxCostPerDay: policy.maxCostPerDay,
    maxCostPerUserPerDay: policy.maxCostPerUserPerDay,
    fallbackChain: policy.fallbackChain ?? [],
    retryPolicy: policy.retryPolicy ?? {
      maxAttempts: 0,
      backoffMs: 1000,
      backoffMultiplier: 2,
      retryableErrors: ["timeout", "5xx"],
    },
    latencyBudgetMs: policy.latencyBudgetMs,
  };
}

/** What every member of the project may see. Stripe ids stay out: see getProjectForAdmin. */
function publicProject(project: Doc<"projects">) {
  return {
    _id: project._id,
    name: project.name,
    slug: project.slug,
    clerkUserId: project.clerkUserId,
    ownerId: projectOwner(project) ?? null,
    // The workspace owner whose plan covers this project, when that is not its creator's own plan.
    workspacePlanOwnerId: coveringPlan(project, Date.now())?.ownerId ?? null,
    clerkOrgId: project.clerkOrgId ?? null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    planTier: projectPlanTier(project, Date.now()),
    // The plan whose history the project keeps: for 30 days after a plan drops that is still the earlier one.
    historyPlanTier: historyPlanTier(project, Date.now()),
    stripeSubscriptionStatus: project.stripeSubscriptionStatus ?? null,
    aiCheckLevel: project.aiCheckLevel ?? 0,
    subscriptionCurrentPeriodEnd: project.subscriptionCurrentPeriodEnd ?? null,
    cancelAtPeriodEnd: project.cancelAtPeriodEnd ?? false,
    clientName: project.clientName ?? null,
    reportNotes: project.reportNotes ?? null,
    apiKeyPrefix: project.apiKeyPrefix,
    apiKeyLast4: project.apiKeyLast4,
    apiKeyStatus: project.apiKeyStatus,
    apiKeyPausedAt: project.apiKeyStatus === "paused" ? project.apiKeyPausedAt ?? null : null,
    apiKeyPausedKey: project.apiKeyStatus === "paused" ? project.apiKeyPausedKey ?? null : null,
    apiKeyCreatedAt: project.apiKeyCreatedAt,
    // Any key of the project, so pages can tell whether it has data. The main key's own time is separate.
    apiKeyLastUsedAt: lastKeyUse(project),
    mainKeyLastUsedAt: project.apiKeyLastUsedAt ?? null,
    apiKeyScope: project.apiKeyScope ?? "full",
    apiKeyExpiresAt: project.apiKeyExpiresAt ?? null,
    onboardingStep: project.onboardingStep ?? null,
    onboardingDismissedAt: project.onboardingDismissedAt ?? null,
    onboardingSdk: project.onboardingSdk ?? null,
    costThresholdUsd: project.costThresholdUsd,
    maxDurationSeconds: project.maxDurationSeconds,
    maxStallMinutes: project.maxStallMinutes,
    // Anyone who has one of these addresses can post to the channel, so only the masked form leaves the server.
    slackWebhookUrl: project.slackWebhookUrl ? maskAddress(project.slackWebhookUrl) : null,
    teamsWebhookUrl: project.teamsWebhookUrl ? maskAddress(project.teamsWebhookUrl) : null,
    hasDiscordWebhook: Boolean(project.discordWebhookUrl),
    runtimePolicy: project.runtimePolicy ?? null,
    redactionEnabled: project.redactionEnabled ?? true,
    redactionRules: project.redactionRules ?? [],
    retentionDays: project.retentionDays ?? 365,
    experimentRetentionDays: project.experimentRetentionDays ?? null,
    retentionLocked: project.retentionLocked ?? false,
  };
}

type KeyIdentity = { subject: string; tokenIdentifier: string; email?: string };

/** Refuses a name another project in the same workspace already uses (case and outer spaces ignored), so the project menu never shows two alike. */
async function assertProjectNameFree(ctx: MutationCtx, scope: { clerkOrgId?: string; clerkUserId?: string }, name: string, except?: Id<"projects">) {
  if (!scope.clerkOrgId && !scope.clerkUserId) return;
  const wanted = name.trim().toLowerCase();
  const siblings = scope.clerkOrgId
    ? await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", scope.clerkOrgId)).collect()
    : await ctx.db.query("projects").withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", scope.clerkUserId)).collect();
  if (siblings.some((project) => project._id !== except && project.name.trim().toLowerCase() === wanted)) {
    throw new ConvexError({ code: "project_name_taken", message: `A project called "${name.trim()}" already exists here. Pick another name.` });
  }
}

/** Creates a project owned by the signed-in user with a fresh API key. Shared by the dashboard and terminal login. */
export async function insertProjectWithKey(
  ctx: MutationCtx,
  identity: KeyIdentity,
  name: string,
  onboardingStep?: "api-key",
  presetApiKey?: string,
) {
  // A confirmed email comes before the first key, so throwaway sign-ups cannot send data.
  if (identity.email) {
    const account = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "user",
      where: [{ field: "email", value: identity.email.toLowerCase() }],
    })) as { emailVerified?: boolean } | null;
    if (account && account.emailVerified === false) {
      throw new ConvexError({ code: "email_not_verified", message: "Confirm your email first. We sent you a link when you signed up." });
    }
  }

  // The plan belongs to the account and its spans are shared by its projects, so each plan caps how many projects it covers.
  // In a workspace whose owner has at least as good a plan, the project goes on that plan and counts toward its cap instead.
  const now = Date.now();
  const clerkOrgId = getOrgId(identity);
  const account = await billingAccountFor(ctx, identity.subject);
  const own = creatorPlan(account, await ownedProjects(ctx, identity.subject), now);
  const workspacePlan = clerkOrgId ? await workspacePlanFor(ctx, clerkOrgId, identity.subject, now) : undefined;
  const covered = workspacePlan && TIER_RANK[workspacePlan.planTier] >= TIER_RANK[own.tier] ? workspacePlan : null;
  const tier = covered?.planTier ?? own.tier;
  const limit = maxProjects(tier);
  if (limit !== null && (await planProjects(ctx, covered?.ownerId ?? identity.subject, now)).length >= limit) {
    throw new ConvexError({ code: "project_limit", message: covered ? workspaceProjectLimitMessage(tier, limit) : projectLimitMessage(tier, limit) });
  }

  await assertProjectNameFree(ctx, { clerkOrgId, clerkUserId: identity.subject }, name);
  const slug = `${projectSlugBase(name)}-${randomHex(3)}`;
  const prefix = apiKeyPrefix();
  const plaintextApiKey = presetApiKey ?? `${prefix}${randomHex(16)}`;
  const apiKeyHash = await hmacSha256(plaintextApiKey);

  const projectId = await ctx.db.insert("projects", {
    name,
    slug,
    clerkUserId: identity.subject,
    ownerId: identity.subject,
    clerkOrgId,
    createdAt: now,
    updatedAt: now,
    ...own.fields,
    workspacePlan,
    apiKeyPrefix: prefix,
    apiKeyLast4: plaintextApiKey.slice(-4),
    apiKeyHash,
    apiKeyStatus: "active",
    apiKeyCreatedAt: now,
    costThresholdUsd: 1,
    maxDurationSeconds: 300,
    maxStallMinutes: 5,
    ...(onboardingStep ? { onboardingStep } : {}),
  });

  return { projectId, slug, plaintextApiKey, apiKeyPrefix: prefix, apiKeyLast4: plaintextApiKey.slice(-4) };
}

/**
 * Gives a project one more full-access key beside those it has, or returns false when it has as many as it may.
 * The owner gets an email, since a new key changes nothing else they would notice. The caller must already have checked admin access.
 */
export async function addProjectKey(ctx: MutationCtx, project: Doc<"projects">, identity: KeyIdentity, keyName: string, plaintextApiKey: string) {
  const existing = await ctx.db.query("projectApiKeys").withIndex("by_projectId", (q) => q.eq("projectId", project._id)).take(MAX_EXTRA_KEYS);
  if (existing.length >= MAX_EXTRA_KEYS) return false;
  const now = Date.now();
  const name = cleanKeyName(keyName) || `Terminal, ${new Date(now).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
  const last4 = plaintextApiKey.slice(-4);
  const keyId = await ctx.db.insert("projectApiKeys", {
    projectId: project._id,
    name,
    hash: await hmacSha256(plaintextApiKey),
    prefix: apiKeyPrefix(),
    last4,
    createdAt: now,
    createdBy: identity.subject,
    createdByEmail: identity.email,
  });
  await ctx.db.insert("auditLogs", { projectId: project._id, actorId: identity.subject, actorEmail: identity.email, action: "api_key.added", resource: "apiKey", summary: `API key "${name}" (ending ${last4}) added by terminal sign-in`, createdAt: now });
  const ownerId = await projectContact(ctx, project);
  if (ownerId && !isInternalProject(project)) {
    await ctx.scheduler.runAfter(0, internal.keyAddedEmail.send, { projectId: project._id, projectName: project.name, ownerId, keyId, keyName: name, last4, addedBy: identity.email });
  }
  return true;
}

/** Replaces a project's API key and writes the audit entry. The caller must already have checked admin access. */
export async function rotateProjectKey(
  ctx: MutationCtx,
  project: Doc<"projects">,
  identity: KeyIdentity,
  summary = "Project API key rotated",
  presetApiKey?: string,
  options: { scope?: ApiKeyScope; expiresInDays?: number } = {},
) {
  const prefix = apiKeyPrefix();
  const plaintextApiKey = presetApiKey ?? `${prefix}${randomHex(16)}`;
  const apiKeyHash = await hmacSha256(plaintextApiKey);
  const now = Date.now();

  await ctx.db.patch(project._id, {
    apiKeyHash,
    apiKeyPrefix: prefix,
    apiKeyLast4: plaintextApiKey.slice(-4),
    apiKeyStatus: "active",
    apiKeyCreatedAt: now,
    apiKeyLastUsedAt: undefined,
    // The new key starts unused. A project that already received data has finished setup, so it is not asked to set up again.
    ...(lastKeyUse(project) ? { onboardingDismissedAt: project.onboardingDismissedAt ?? now } : {}),
    apiKeyPausedAt: undefined,
    apiKeyPauseReason: undefined,
    apiKeyPausedKey: undefined,
    // A new key starts with only what was asked for; terminal sign-in passes nothing and gets a full key that never expires.
    apiKeyScope: options.scope && options.scope !== "full" ? options.scope : undefined,
    apiKeyExpiresAt: options.expiresInDays ? now + options.expiresInDays * 86_400_000 : undefined,
    updatedAt: now,
  });
  await ctx.db.insert("auditLogs", {
    projectId: project._id,
    actorId: identity.subject,
    actorEmail: identity.email,
    action: "rotated",
    resource: "api_key",
    summary,
    createdAt: now,
  });

  return { plaintextApiKey, apiKeyPrefix: prefix, apiKeyLast4: plaintextApiKey.slice(-4) };
}

export const createProject = mutation({
  args: { name: v.string() },
  handler: async (ctx, args): Promise<{
    projectId: Id<"projects">;
    name: string;
    slug: string;
    plaintextApiKey: string;
    apiKey: string;
    apiKeyPrefix: string;
    apiKeyLast4: string;
  }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const name = args.name.trim();
    if (!name) {
      throw new Error("Project name is required");
    }

    const { projectId, slug, plaintextApiKey, apiKeyPrefix: prefix, apiKeyLast4 } = await insertProjectWithKey(ctx, identity, name, "api-key");

    return {
      projectId,
      name,
      slug,
      plaintextApiKey,
      apiKey: plaintextApiKey,
      apiKeyPrefix: prefix,
      apiKeyLast4,
    };
  },
});

export const updateOnboardingProgress = mutation({
  args: {
    projectId: v.id("projects"),
    step: v.optional(v.union(v.literal("project"), v.literal("api-key"), v.literal("install"), v.literal("waiting"), v.literal("success"))),
    dismissed: v.optional(v.boolean()),
    sdk: v.optional(v.union(v.literal("python"), v.literal("typescript"))),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAdminProject(project, identity)) throw new Error("Project not found or access denied");
    await ctx.db.patch(args.projectId, {
      ...(args.step ? { onboardingStep: args.step } : {}),
      ...(args.sdk ? { onboardingSdk: args.sdk } : {}),
      ...(args.dismissed !== undefined ? { onboardingDismissedAt: args.dismissed ? Date.now() : undefined } : {}),
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const createProjectForUser = mutation({
  args: {
    clerkUserId: v.string(),
    name: v.string(),
    clerkOrgId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{
    projectId: Id<"projects">;
    name: string;
    slug: string;
    plaintextApiKey: string;
    apiKey: string;
    apiKeyPrefix: string;
    apiKeyLast4: string;
  }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !isAdmin(identity)) {
      throw new Error("Admin access required");
    }

    const name = args.name.trim();
    if (!name) {
      throw new Error("Project name is required");
    }

    const slug = `${projectSlugBase(name)}-${randomHex(3)}`;
    const prefix = apiKeyPrefix();
    const plaintextApiKey = `${prefix}${randomHex(16)}`;
    const apiKeyHash = await hmacSha256(plaintextApiKey);
    const now = Date.now();

    const projectId = await ctx.db.insert("projects", {
      name,
      slug,
      clerkUserId: args.clerkUserId,
      ownerId: args.clerkUserId,
      clerkOrgId: args.clerkOrgId,
      createdAt: now,
      updatedAt: now,
      planTier: "free",
      apiKeyPrefix: prefix,
      apiKeyLast4: plaintextApiKey.slice(-4),
      apiKeyHash,
      apiKeyStatus: "active",
      apiKeyCreatedAt: now,
      costThresholdUsd: 1,
      maxDurationSeconds: 300,
      maxStallMinutes: 5,
    });
    if (args.clerkOrgId) await refreshWorkspacePlan(ctx, args.clerkOrgId);

    return {
      projectId,
      name,
      slug,
      plaintextApiKey,
      apiKey: plaintextApiKey,
      apiKeyPrefix: prefix,
      apiKeyLast4: plaintextApiKey.slice(-4),
    };
  },
});

/** True when an active evaluator's newest version grades live traces, so ingest only queues the per-span background job when it has work. */
async function hasOnlineEvaluators(ctx: QueryCtx, projectId: Id<"projects">) {
  const evaluators = await ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(100);
  for (const evaluator of evaluators) {
    if (!evaluator.active) continue;
    const version = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluator._id)).order("desc").first();
    if (version?.config.enabledOnline) return true;
  }
  return false;
}

export const getProjectByApiKey = query({
  args: { apiKeyHash: v.string() },
  handler: async (ctx, { apiKeyHash }) => {
    const project = await projectForKeyHash(ctx, apiKeyHash);

    // Expired keys resolve to nothing; scope is returned so each route checks what the key may do.
    if (!project || !keyAllows(project, "runtime", Date.now())) {
      return null;
    }
    const now = Date.now();
    const owner = projectPayer(project, now);
    // On a workspace owner's plan the copy on the project decides, so the plan and the account it counts against always match.
    const account = owner && !coveringPlan(project, now) ? await billingAccountFor(ctx, owner) : null;
    const planTier = account ? effectivePlanTier(account.planTier, account.pastDueSince, now) : projectPlanTier(project, now);

    return {
      hasOnlineEvaluators: await hasOnlineEvaluators(ctx, project._id),
      _id: project._id,
      name: project.name,
      apiKeyScope: project.apiKeyScope ?? "full",
      apiKeyExpiresAt: project.apiKeyExpiresAt ?? null,
      apiKeyPrefix: project.apiKeyPrefix,
      apiKeyLast4: project.apiKeyLast4,
      redactionEnabled: project.redactionEnabled ?? true,
      redactionRules: project.redactionRules ?? [],
      retentionDays: project.retentionDays ?? 365,
      planTier,
      // The account whose shared monthly spans this project draws from. A Free owner who never opened checkout has no account row
      // yet and still shares one count across their Free projects. A paid project without an account row (an older per-project plan)
      // counts alone, so its spans never use up the owner's Free allowance.
      ownerId: account || planTier === "free" || coveringPlan(project, now) ? owner : undefined,
      apiKeyLastUsedAt: project.apiKeyLastUsedAt ?? null,
      modelPrices: project.modelPrices ?? [],
    };
  },
});

/** True when the key exists but was paused for abuse, so ingest can say so instead of "Invalid API key". */
export const isApiKeyPaused = query({
  args: { apiKeyHash: v.string() },
  handler: async (ctx, { apiKeyHash }) => {
    const project = await projectForKeyHash(ctx, apiKeyHash);
    return project?.apiKeyStatus === "paused";
  },
});

/**
 * Called by ingest when a Free key keeps hitting its rate limit. The hash is the credential, as in markApiKeyUsed.
 * Only the call that changes the key from active to paused emails the owner, so each pause sends one email.
 */
export const pauseApiKeyForAbuse = mutation({
  args: { projectId: v.id("projects"), apiKeyHash: v.string(), reason: v.string() },
  handler: async (ctx, args) => {
    const project = await projectForKeyHash(ctx, args.apiKeyHash);
    if (!project || project._id !== args.projectId || project.apiKeyStatus !== "active" || projectPlanTier(project, Date.now()) !== "free") return null;
    const now = Date.now();
    const pausedKey = await keyLabel(ctx, project);
    await ctx.db.patch(project._id, { apiKeyStatus: "paused", apiKeyPausedAt: now, apiKeyPauseReason: args.reason, apiKeyPausedKey: pausedKey, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      projectId: project._id,
      actorId: "system",
      action: "api_key.paused",
      resource: "apiKey",
      summary: `API keys paused automatically, set off by ${pausedKey}: ${args.reason}`,
      createdAt: now,
    });
    const ownerId = await projectContact(ctx, project);
    if (ownerId && !isInternalProject(project)) await ctx.scheduler.runAfter(0, internal.keyPausedEmail.send, { projectId: project._id, projectName: project.name, ownerId, pausedKey, pausedAt: now });
    return null;
  },
});

/** Turns a key that was paused for sending too much back on, unchanged, so agents using it need no update. */
export const resumeApiKey = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    if (!canAdminProject(project, identity)) throw new Error("Admin access required");
    if (project.apiKeyStatus !== "paused") return null;
    const now = Date.now();
    await ctx.db.patch(projectId, { apiKeyStatus: "active", apiKeyPausedAt: undefined, apiKeyPauseReason: undefined, apiKeyPausedKey: undefined, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      projectId,
      actorId: identity.subject,
      actorEmail: identity.email,
      action: "api_key.resumed",
      resource: "apiKey",
      summary: "API key turned back on",
      createdAt: now,
    });
    return null;
  },
});

export const markApiKeyUsed = mutation({
  args: { projectId: v.id("projects"), apiKeyHash: v.string(), lastUsedAt: v.number() },
  handler: async (ctx, args) => {
    const project = await projectForKeyHash(ctx, args.apiKeyHash);
    if (!project || project._id !== args.projectId || !keyAllows(project, "runtime", Date.now())) {
      throw new Error("Invalid API key");
    }
    await recordKeyUse(ctx, project, args.lastUsedAt);
    return null;
  },
});

export const getProjectsByUserOrOrg = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const clerkOrgId = getOrgId(identity);
    const projects = clerkOrgId
      ? await ctx.db
        .query("projects")
        .withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", clerkOrgId))
        .order("desc")
        .take(50)
      : await ctx.db
        .query("projects")
        .withIndex("by_clerkUserId", (q) =>
          q.eq("clerkUserId", identity.subject),
        )
        .order("desc")
        .take(50);

    return projects.map(publicProject);
  },
});

/** Per-project numbers for the projects overview: today's runs, cost and failures, plus this month's spend. */
export const getHubSummaries = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const clerkOrgId = getOrgId(identity);
    const projects = clerkOrgId
      ? await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", clerkOrgId)).order("desc").take(50)
      : await ctx.db.query("projects").withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", identity.subject)).order("desc").take(50);

    const now = Date.now();
    // From the start of the month or of the day before the 24-hour strip, whichever is earlier.
    const windowStart = new Date(hubWindowStart(now) - 24 * 3_600_000).toISOString();
    const monthStart = startOfUtcMonth(now);
    const since = windowStart < monthStart ? windowStart : monthStart;
    return await Promise.all(projects.map(async (project) => {
      const runs = await ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", project._id).gte("createdAt", since))
        .order("desc")
        .take(500);
      // A quiet month still shows when the project last ran, so it is not mistaken for one that never did.
      const latest = runs.length ? [] : await ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", project._id))
        .order("desc")
        .take(1);
      return { projectId: project._id, ...summarizeHubRuns([...runs, ...latest], now) };
    }));
  },
});

export const getProjectById = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    return publicProject(project);
  },
});

async function projectForAdmin(ctx: QueryCtx, projectId: Id<"projects">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;

  const project = await ctx.db.get(projectId);
  if (!project || !canAccessProject(project, identity)) return null;
  if (!canAdminProject(project, identity)) return null;

  return { identity, project, shown: { ...publicProject(project), canLockRetention: canLockRetention(project, identity) } };
}

/**
 * For the web server's own routes: also holds the Stripe ids they need. Pages use getProjectSettings instead.
 * The ids of a plan bought for this project go only to the project's owner, whose plan it is, so another admin can
 * never open that person's billing portal or pay with their saved card.
 */
export const getProjectForAdmin = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const found = await projectForAdmin(ctx, projectId);
    if (!found) return null;
    const { identity, project, shown } = found;
    const plan = projectOwner(project) === identity.subject ? project : null;
    return {
      ...shown,
      canPayForPlan: await canPayForPlan(ctx, project, identity.subject),
      stripeCustomerId: plan?.stripeCustomerId ?? null,
      stripeSubscriptionId: plan?.stripeSubscriptionId ?? null,
      stripePriceId: plan?.stripePriceId ?? null,
      // Any admin can change or stop the project's AI check level, and deleting the project ends it.
      aiCheckLevelSubscriptionId: project.aiCheckLevelSubscriptionId ?? null,
    };
  },
});

/** A plan covers what its payer made, and a Team plan also the workspace they created, so only they can buy one for a project. */
async function canPayForPlan(ctx: QueryCtx, project: Doc<"projects">, userId: string) {
  const owner = projectOwner(project);
  return !owner || owner === userId || (project.clerkOrgId ? (await workspaceCreator(ctx, project.clerkOrgId)) === userId : false);
}

/** What checkout accepts: as above, and nobody pays for a project that someone else's plan already covers. */
async function canBuyPlan(ctx: QueryCtx, project: Doc<"projects">, userId: string) {
  const covering = coveringPlan(project, Date.now())?.ownerId;
  return (!covering || covering === userId) && canPayForPlan(ctx, project, userId);
}

/** What the signed-in person may do here, so pages can leave out buttons the server would refuse. Every change still does its own check. */
export const myAccess = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity && await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const canAdmin = canAdminProject(project, identity);
    return { canChange: roleCanChange(project, identity), canAdmin, canPay: canAdmin && (await canBuyPlan(ctx, project, identity.subject)) };
  },
});

/**
 * True for a workspace's creator on a project a teammate made there: Pro covers only what its payer made, so checkout
 * takes nothing below Team from them. Upgrade buttons read this to offer a plan that works.
 */
export const onlyTeamCovers = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity && await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return false;
    const owner = projectOwner(project);
    return Boolean(owner && owner !== identity.subject && project.clerkOrgId) && (await workspaceCreator(ctx, project.clerkOrgId!)) === identity.subject;
  },
});

/** The project as an admin's settings page shows it. Null for anyone who is not an admin. */
export const getProjectSettings = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => (await projectForAdmin(ctx, projectId))?.shown ?? null,
});

/** Locks or unlocks both retention windows. Locked, only an organization admin can change them. */
export const setRetentionLock = mutation({
  args: { projectId: v.id("projects"), locked: v.boolean() },
  handler: async (ctx, { projectId, locked }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    if (!canLockRetention(project, identity)) throw new Error("Only an organization admin can lock retention");
    if ((project.retentionLocked ?? false) === locked) return;
    const now = Date.now();
    await ctx.db.patch(projectId, { retentionLocked: locked || undefined, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      projectId,
      actorId: identity.subject,
      actorEmail: identity.email,
      action: "updated",
      resource: "project_settings",
      summary: locked ? "Retention locked" : "Retention unlocked",
      createdAt: now,
    });
  },
});

export const getProjectRouteState = query({
  args: { projectId: v.string() },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return { status: "unauthenticated" as const, projectId: null };
    }

    const normalizedProjectId = ctx.db.normalizeId("projects", projectId);
    const existingProjects = await getProjectsForIdentity(ctx, identity);

    if (!normalizedProjectId) {
      return {
        status: existingProjects.length
          ? ("not_found" as const)
          : ("no_projects" as const),
        projectId: null,
      };
    }

    const project = await ctx.db.get(normalizedProjectId);
    // The page then switches to the project's workspace. Only a current member is told which one it is.
    const workspaceId = project?.clerkOrgId && project.clerkOrgId !== getOrgId(identity)
      && (await membership(ctx, project.clerkOrgId, identity.subject)) ? project.clerkOrgId : undefined;
    if (!project || !canAccessProject(project, identity)) {
      return {
        status: existingProjects.length
          ? ("not_found" as const)
          : ("no_projects" as const),
        projectId: null,
        workspaceId,
      };
    }

    return {
      status: "ready" as const,
      projectId: project._id,
      projectName: project.name,
      workspaceId,
    };
  },
});

export const getById = query({
  args: { id: v.id("projects") },
  handler: async (ctx, { id }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(id);
    if (!project || !canAccessProject(project, identity)) return null;

    return publicProject(project);
  },
});

/** Who onboarding emails for this project go to: the signed-in caller, and only if they can open the project. */
export const lifecycleRecipient = query({
  args: { projectId: v.id("projects") },
  returns: v.union(v.object({ email: v.string(), name: v.string() }), v.null()),
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const email = identity?.email?.trim().toLowerCase();
    if (!identity || !email) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    return { email, name: identity.name ?? "" };
  },
});

export const getProjectsByOrg = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const projects = await getProjectsForIdentity(ctx, identity);
    return projects.map(publicProject);
  },
});

export const getProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    return publicProject(project);
  },
});

// Upper bound on runs and alerts read per management summary so the totals
// stay accurate for busy projects while the query remains within read limits.
const MANAGEMENT_SUMMARY_SCAN_LIMIT = 2000;

export const getProjectManagementSummary = query({
  args: { projectId: v.id("projects"), environment: v.optional(v.string()), days: v.optional(v.number()), traceName: v.optional(v.string()), sessionId: v.optional(v.string()), endUserId: v.optional(v.string()), release: v.optional(v.string()), model: v.optional(v.string()) },
  handler: async (ctx, { projectId, environment, days, traceName, sessionId, endUserId, release, model }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    const allRuns = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(MANAGEMENT_SUMMARY_SCAN_LIMIT);
    const sessions = traceName || endUserId
      ? await ctx.db.query("sessions").withIndex("by_projectId_and_lastSeenAt", (q) => q.eq("projectId", projectId)).take(500)
      : [];
    const matchingSessionIds = sessions.filter((session) =>
      (!traceName || session.traceName?.toLowerCase().includes(traceName.toLowerCase())) &&
      (!endUserId || session.endUserId?.toLowerCase().includes(endUserId.toLowerCase())),
    ).map((session) => session.sessionId);
    const cutoff = days && days > 0 ? Date.now() - days * 24 * 60 * 60 * 1000 : null;
    const runs = environment && environment !== "all"
      ? allRuns.filter((run) => run.environment === environment)
      : allRuns;
    const rangedRuns = cutoff === null
      ? runs
      : runs.filter((run) => Date.parse(run.createdAt ?? run.startedAt) >= cutoff);
    const filteredRuns = rangedRuns.filter((run) =>
      (!traceName || run.runId.toLowerCase().includes(traceName.toLowerCase()) || matchingSessionIds.includes(run.sessionId ?? "")) &&
      (!sessionId || run.sessionId?.toLowerCase().includes(sessionId.toLowerCase())) &&
      (!release || run.release?.toLowerCase().includes(release.toLowerCase())) &&
      (!model || model === "All models" || run.primaryModel?.toLowerCase().includes(model.toLowerCase())) &&
      (!endUserId || matchingSessionIds.includes(run.sessionId ?? "")),
    );

    const alerts = await ctx.db
      .query("alerts")
      .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
      .take(MANAGEMENT_SUMMARY_SCAN_LIMIT);

    const totalRuns = filteredRuns.length;
    const activeRuns = filteredRuns.filter((run) => run.status === "running").length;
    const failedRuns = filteredRuns.filter((run) => run.status === "failed").length;
    const completedRuns = filteredRuns.filter((run) => run.status === "completed").length;
    // Test-trace runs stay in the list but do not count toward totals.
    const countedRuns = filteredRuns.filter((run) => !run.testTrace);
    const totalSpans = countedRuns.reduce((sum, run) => sum + run.spanCount, 0);
    const totalCostUsd = countedRuns.reduce((sum, run) => sum + run.totalCostUsd, 0);
    const lastRun = filteredRuns[0] ?? null;

    return {
      project: publicProject(project),
      environments: [...new Set(allRuns.map((run) => run.environment).filter((value): value is string => Boolean(value)))].sort(),
      models: [...new Set(allRuns.map((run) => run.primaryModel).filter((value): value is string => Boolean(value)))].sort(),
      totals: {
        totalRuns,
        activeRuns,
        completedRuns,
        failedRuns,
        totalSpans,
        totalCostUsd,
        unknownCostSteps: unknownCostSteps(countedRuns),
        alertCount: alerts.length,
      },
      latestActivityAt:
        lastRun?.lastSpanAt ?? lastRun?.createdAt ?? lastRun?.startedAt ?? null,
      recentRuns: filteredRuns.slice(0, 8).map((run) => ({
        _id: run._id,
        runId: run.runId,
        status: run.status,
        spanCount: run.spanCount,
        totalCostUsd: run.totalCostUsd,
        unknownCostSteps: unknownCostSteps([run]),
        startedAt: run.startedAt,
        lastSpanAt: run.lastSpanAt ?? null,
        primaryModel: run.primaryModel ?? null,
      })),
    };
  },
});

async function getProjectsForIdentity(
  ctx: QueryCtx,
  identity: { subject: string; tokenIdentifier: string },
) {
  const clerkOrgId = getOrgId(identity);
  return clerkOrgId
    ? await ctx.db
      .query("projects")
      .withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", clerkOrgId))
      .order("desc")
      .take(50)
    : await ctx.db
      .query("projects")
      .withIndex("by_clerkUserId", (q) =>
        q.eq("clerkUserId", identity.subject),
      )
      .order("desc")
      .take(50);
}

export const updateProject = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.optional(v.string()),
    clientName: v.optional(v.string()),
    reportNotes: v.optional(v.string()),
    costThresholdUsd: v.optional(v.number()),
    maxDurationSeconds: v.optional(v.number()),
    maxStallMinutes: v.optional(v.number()),
    slackWebhookUrl: v.optional(v.string()),
    teamsWebhookUrl: v.optional(v.string()),
    discordWebhookUrl: v.optional(v.string()),
    redactionEnabled: v.optional(v.boolean()),
    redactionRules: v.optional(v.array(v.string())),
    retentionDays: v.optional(v.number()),
    experimentRetentionDays: v.optional(v.union(v.number(), v.null())),
    runtimePolicy: v.optional(v.object({
      enforcementMode: v.union(v.literal("observe"), v.literal("enforce")),
      maxCostPerRun: v.optional(v.number()),
      maxCostPerDay: v.optional(v.number()),
      maxCostPerUserPerDay: v.optional(v.number()),
      fallbackChain: v.array(v.string()),
      retryPolicy: v.object({
        maxAttempts: v.number(),
        backoffMs: v.number(),
        backoffMultiplier: v.number(),
        retryableErrors: v.array(v.string()),
      }),
      latencyBudgetMs: v.optional(v.number()),
    })),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccessProject(project, identity)) {
      throw new Error("Project not found or access denied");
    }
    if (!canAdminProject(project, identity)) {
      throw new Error("Admin access required");
    }

    const { projectId, ...rawUpdates } = args;
    // A form that sends back the masked address it was shown is not changing it.
    for (const field of ["slackWebhookUrl", "teamsWebhookUrl", "discordWebhookUrl"] as const) {
      if (project[field] && isMasked(rawUpdates[field])) delete rawUpdates[field];
    }
    // Patch only the fields this form sent; a patched undefined would delete the stored value.
    const updates = Object.fromEntries(
      Object.entries(validateProjectSettings(rawUpdates)).filter(([key]) => key in rawUpdates),
    ) as Partial<ReturnType<typeof validateProjectSettings>>;
    // Forms resend the current name with every save, so only a real rename is checked; older look-alike names stay saveable.
    if (updates.name !== undefined && updates.name.trim().toLowerCase() !== project.name.trim().toLowerCase()) {
      await assertProjectNameFree(ctx, { clerkOrgId: project.clerkOrgId, clerkUserId: project.clerkUserId }, updates.name, projectId);
    }
    // Held history counts here: the forms send the current window back with every save, and a cut to the new plan's days would delete it.
    const tier = historyPlanTier(project, Date.now());
    const planDays = planRetentionDays(tier);
    if (updates.retentionDays !== undefined && planDays !== null && updates.retentionDays > planDays) {
      throw new Error(`Your plan keeps data for ${planDays} days. Upgrade to keep it longer.`);
    }
    if (updates.experimentRetentionDays !== undefined && planDays !== null && updates.experimentRetentionDays > planDays) {
      throw new Error(`Your plan keeps experiments for ${planDays} days at most. Upgrade to keep them longer.`);
    }
    // Forms resend the current window with every save, so only a real change counts against the lock.
    const tracesChange = updates.retentionDays !== undefined && effectiveRetentionDays(tier, updates.retentionDays) !== effectiveRetentionDays(tier, project.retentionDays);
    const experimentsChange = "experimentRetentionDays" in updates && updates.experimentRetentionDays !== project.experimentRetentionDays;
    if (project.retentionLocked && (tracesChange || experimentsChange) && !canLockRetention(project, identity)) {
      throw new Error("Retention is locked by an organization admin");
    }
    await ctx.db.patch(projectId, {
      ...updates,
      updatedAt: Date.now(),
    });
    await ctx.db.insert("auditLogs", {
      projectId,
      actorId: identity.subject,
      actorEmail: identity.email,
      action: "updated",
      resource: "project_settings",
      summary: "Project settings updated",
      metadata: { fields: Object.keys(updates).join(",") },
      createdAt: Date.now(),
    });
  },
});

/** The subscriptions the server has to stop before it deletes this project. Null for anyone who may not delete it. */
export const subscriptionsToStopOnDelete = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity && (await ctx.db.get(projectId));
    if (!project || !canAccessProject(project, identity) || !canAdminProject(project, identity)) return null;
    return subscriptionsToStop(ctx, project);
  },
});

export const deleteProject = mutation({
  args: {
    projectId: v.id("projects"),
    confirmationName: v.string(),
    confirmationWord: v.string(),
  },
  handler: async (ctx, { projectId, confirmationName, confirmationWord }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) {
      throw new Error("Project not found or access denied");
    }
    if (!canAdminProject(project, identity)) {
      throw new Error("Admin access required");
    }

    if (confirmationName !== project.name || confirmationWord !== "DELETE") {
      throw new Error("Project deletion confirmation did not match");
    }

    // A plan still linked to this project (bought before plans moved to the account) moves to the owner's account
    // instead of ending with the project. Only a second, extra plan that cannot move is returned for cancelling.
    const subscriptionIds = await subscriptionsToStop(ctx, project);
    const linked = project.stripeSubscriptionId;
    const kept = linked ? await adoptProjectSubscription(ctx, project) : null;

    // Removing the project first stops ingestion at once (its API key no longer resolves).
    // The rest of its data is cleared in batches so large projects never hit a transaction limit.
    await ctx.db.delete(projectId);
    await ctx.scheduler.runAfter(0, internal.projectData.purgeBatch, { projectId });
    // Stripe and trace storage are out of reach here, so what they still hold is written down in the same transaction.
    // The daily job works through it, whichever way this mutation was called.
    await ctx.db.insert("projectDeletions", {
      deletedProjectId: projectId,
      subscriptionIds,
      deletedAt: Date.now(),
    });
    return { cancelSubscriptionId: linked && kept?.stripeSubscriptionId !== linked ? linked : null };
  },
});

export const rotateApiKey = mutation({
  args: {
    projectId: v.id("projects"),
    scope: v.optional(apiKeyScopeValidator),
    expiresInDays: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{
    plaintextApiKey: string;
    apiKeyPrefix: string;
    apiKeyLast4: string;
  }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccessProject(project, identity)) {
      throw new Error("Project not found or access denied");
    }
    if (!canAdminProject(project, identity)) {
      throw new Error("Admin access required");
    }

    if (args.expiresInDays !== undefined && !(API_KEY_EXPIRY_DAYS as readonly number[]).includes(args.expiresInDays)) {
      throw new ConvexError({ code: "invalid_expiry", message: `Expiry must be one of ${API_KEY_EXPIRY_DAYS.join(", ")} days.` });
    }
    const scopeNote = args.scope && args.scope !== "full" ? `, ${args.scope} only` : "";
    const expiryNote = args.expiresInDays ? `, expires in ${args.expiresInDays} days` : "";
    return rotateProjectKey(ctx, project, identity, `Project API key rotated${scopeNote}${expiryNote}`, undefined, { scope: args.scope, expiresInDays: args.expiresInDays });
  },
});

/** The project's extra keys, newest first, for its admins. Never includes a hash. Null for anyone else. */
export const listExtraKeys = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity && (await ctx.db.get(projectId));
    if (!project || !canAccessProject(project, identity) || !canAdminProject(project, identity)) return null;
    const keys = await ctx.db.query("projectApiKeys").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(MAX_EXTRA_KEYS);
    return keys.map((key) => ({
      _id: key._id,
      name: key.name,
      apiKeyPrefix: key.prefix,
      apiKeyLast4: key.last4,
      scope: key.scope ?? ("full" as const),
      expiresAt: key.expiresAt ?? null,
      createdAt: key.createdAt,
      createdByEmail: key.createdByEmail ?? null,
      lastUsedAt: key.lastUsedAt ?? null,
    }));
  },
});

/** The extra key and its project, for someone who may manage them. */
async function extraKeyForAdmin(ctx: MutationCtx, keyId: Id<"projectApiKeys">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  const key = await ctx.db.get(keyId);
  const project = key && (await ctx.db.get(key.projectId));
  if (!key || !project || !canAccessProject(project, identity)) throw new Error("Key not found or access denied");
  if (!canAdminProject(project, identity)) throw new Error("Admin access required");
  return { key, identity };
}

export const renameExtraKey = mutation({
  args: { keyId: v.id("projectApiKeys"), name: v.string() },
  handler: async (ctx, args) => {
    const { key, identity } = await extraKeyForAdmin(ctx, args.keyId);
    const name = cleanKeyName(args.name);
    if (!name) throw new ConvexError({ code: "name_required", message: "Give the key a name." });
    if (name === key.name) return null;
    await ctx.db.patch(key._id, { name });
    await ctx.db.insert("auditLogs", { projectId: key.projectId, actorId: identity.subject, actorEmail: identity.email, action: "api_key.renamed", resource: "apiKey", summary: `API key "${key.name}" (ending ${key.last4}) renamed to "${name}"`, createdAt: Date.now() });
    return null;
  },
});

/** Stops one extra key. The main key and the other extra keys keep working. */
export const revokeExtraKey = mutation({
  args: { keyId: v.id("projectApiKeys") },
  handler: async (ctx, args) => {
    const { key, identity } = await extraKeyForAdmin(ctx, args.keyId);
    await revokeKey(ctx, key, identity, "revoked");
    return null;
  },
});

async function revokeKey(ctx: MutationCtx, key: Doc<"projectApiKeys">, identity: KeyIdentity, how: string) {
  await ctx.db.delete(key._id);
  await ctx.db.insert("auditLogs", { projectId: key.projectId, actorId: identity.subject, actorEmail: identity.email, action: "api_key.revoked", resource: "apiKey", summary: `API key "${key.name}" (ending ${key.last4}) ${how}`, createdAt: Date.now() });
}

/** The extra keys someone made in a workspace's projects, whether or not they are still in it. Null unless the caller is an owner or admin there. */
async function keysMadeBy(ctx: QueryCtx, organizationId: string, userId: string) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || getOrgId(identity) !== organizationId || !["owner", "admin", "org:admin"].includes(getOrgRole(identity) ?? "")) return null;
  const keys = await ctx.db.query("projectApiKeys").withIndex("by_createdBy", (q) => q.eq("createdBy", userId)).collect();
  const withProject = await Promise.all(keys.map(async (key) => ({ key, project: await ctx.db.get(key.projectId) })));
  return { identity, made: withProject.flatMap(({ key, project }) => (project?.clerkOrgId === organizationId ? [{ key, project }] : [])) };
}

/** What a teammate's extra keys are, for an owner or admin about to remove them. */
export const listMemberKeys = query({
  args: { organizationId: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const found = await keysMadeBy(ctx, args.organizationId, args.userId);
    return found && found.made.map(({ key, project }) => ({ _id: key._id, name: key.name, last4: key.last4, projectId: project._id, projectName: project.name, lastUsedAt: key.lastUsedAt ?? null }));
  },
});

/** Revokes the picked keys of a teammate who is being removed. Keys that are already gone are skipped. */
export const revokeMemberKeys = mutation({
  args: { organizationId: v.string(), userId: v.string(), keyIds: v.array(v.id("projectApiKeys")) },
  handler: async (ctx, args) => {
    const found = await keysMadeBy(ctx, args.organizationId, args.userId);
    if (!found) throw new Error("Admin access required");
    const picked = found.made.filter(({ key }) => args.keyIds.includes(key._id));
    for (const { key } of picked) await revokeKey(ctx, key, found.identity, `made by ${key.createdByEmail ?? "a teammate"} revoked when they were removed from the workspace`);
    return picked.length;
  },
});

export const getRuntimePolicy = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    return project.runtimePolicy ?? null;
  },
});

export const getRuntimePolicyByApiKey = query({
  args: { apiKeyHash: v.string() },
  handler: async (ctx, { apiKeyHash }) => {
    const project = await projectForKeyHash(ctx, apiKeyHash);

    if (!project || !keyAllows(project, "runtime", Date.now())) return null;

    return project.runtimePolicy ?? null;
  },
});

export const sendTestAlert = action({
  args: {
    projectId: v.id("projects"),
    channel: v.optional(v.union(v.literal("slack"), v.literal("teams"), v.literal("discord"))),
  },
  handler: async (ctx, { projectId, channel = "slack" }) => {
    const project = await ctx.runQuery(api.projects.getProjectForAdmin, {
      projectId,
    });

    if (!project) {
      throw new Error("Project not found or access denied");
    }

    const { address, internalTest } = await ctx.runQuery(internal.chatAlerts.addressForTest, { projectId, channel });
    if (internalTest) throw new Error(INTERNAL_TEST_SENDS_NOTHING);
    const label = { slack: "Slack", teams: "Teams", discord: "Discord" }[channel];
    if (!address) throw new Error(`Add a ${label} webhook URL before sending a test alert`);
    const connected = `Project ${project.name} is connected to this ${label} channel.`;
    const body = {
      slack: {
        text: "uncoil test alert",
        blocks: ["*uncoil test alert*", connected].map((text) => ({ type: "section", text: { type: "mrkdwn", text } })),
      },
      teams: { "@type": "MessageCard", "@context": "http://schema.org/extensions", summary: "uncoil test alert", themeColor: "000000", title: "uncoil test alert", text: connected },
      discord: { content: `uncoil test alert: project ${project.name} is connected to this Discord channel.`, allowed_mentions: { parse: [] } },
    }[channel];

    // A failed fetch names the full address in its error, so that error is never passed on.
    const status = await fetch(address, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    }).then((response) => (response.ok ? "ok" : response.status), () => "unreachable");
    if (status !== "ok") {
      console.error(`${label} test alert failed`, { status });
      throw new Error(`${label} test alert failed`);
    }

    return { ok: true };
  },
});
