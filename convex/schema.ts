import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { widgetConfigValidator, widgetLayoutValidator } from "./dashboardWidgetConfig";
import { apiKeyScopeValidator } from "./apiKeyAccess";

const topRunsValidator = v.array(v.object({ runId: v.string(), n: v.number() }));

export default defineSchema({
  projects: defineTable({
    name: v.string(),
    slug: v.optional(v.string()),
    clerkUserId: v.optional(v.string()),
    // Auth user id of the project's creator. Replaces the legacy clerkUserId name; both are written until the old one is retired.
    ownerId: v.optional(v.string()),
    clerkOrgId: v.optional(v.string()),
    createdAt: v.optional(v.number()),
    updatedAt: v.optional(v.number()),
    planTier: v.optional(v.union(
      v.literal("free"),
      v.literal("pro"),
      v.literal("team"),
      v.literal("enterprise"),
    )),
    guardMaxCostUsd: v.optional(v.number()), // project-wide cost cap per run, fetched by the SDK Spend Guard
    aiCheckLevel: v.optional(v.number()), // extra AI checks per month bought on top of a paid plan (one of AI_CHECK_LEVELS)
    aiCheckLevelSubscriptionId: v.optional(v.string()), // the Stripe subscription that pays for aiCheckLevel, separate from the plan's
    aiCheckLevelStoppedOnFree: v.optional(v.boolean()), // we set the level to end after its paid month because the project is on Free; undone when a plan covers it again
    aiCheckLevelEventAt: v.optional(v.number()), // Stripe event time of the last level change applied, so late events are dropped
    hostedAi: v.optional(v.object({ provider: v.string(), by: v.string(), at: v.number() })), // who agreed to AI on Uncoil's key, when, and for which AI (HOSTED_AI.id); unset means off
    aiCheckAlertsOff: v.optional(v.boolean()), // owner turned off the AI check emails at 80% and at zero
    stripeCustomerId: v.optional(v.string()),
    stripeSubscriptionId: v.optional(v.string()),
    stripeSubscriptionStatus: v.optional(v.string()),
    pastDueSince: v.optional(v.number()),
    // The Team or Enterprise plan of the owner who created the project's workspace, when someone else made the project. Kept
    // beside the project's own plan above, so the project falls back to that one when this ends. Read through coveringPlan
    // and projectPlanTier.
    workspacePlan: v.optional(v.object({
      ownerId: v.string(),
      organizationId: v.string(), // the workspace it was given in, so it ends when the project leaves
      planTier: v.union(v.literal("team"), v.literal("enterprise")),
      pastDueSince: v.optional(v.number()),
    })),
    // Set when the project's plan drops: the plan it had, whose longer history is not deleted before `until`. Read through heldHistory.
    heldHistory: v.optional(v.object({ planTier: v.union(v.literal("pro"), v.literal("team"), v.literal("enterprise")), until: v.number() })),
    stripePriceId: v.optional(v.string()),
    subscriptionCurrentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
    lastStripeEventAt: v.optional(v.number()),
    // Newest applied Stripe event time per subscription id, so events of one subscription never block another.
    lastStripeEventBySubscription: v.optional(v.record(v.string(), v.number())),
    clientName: v.optional(v.string()),
    reportNotes: v.optional(v.string()),
    apiKeyPrefix: v.optional(v.string()),
    apiKeyLast4: v.optional(v.string()),
    apiKeyHash: v.optional(v.string()),
    apiKeyStatus: v.optional(v.union(v.literal("active"), v.literal("revoked"), v.literal("paused"))),
    apiKeyPausedAt: v.optional(v.number()),
    apiKeyPauseReason: v.optional(v.string()),
    /** Which key set off the pause, as shown to people: its name and last four characters. */
    apiKeyPausedKey: v.optional(v.string()),
    apiKeyCreatedAt: v.optional(v.number()),
    // What the key may do; unset means full access, so keys made before scopes keep working.
    apiKeyScope: v.optional(apiKeyScopeValidator),
    // When the key stops working (ms since epoch); unset means it never expires.
    apiKeyExpiresAt: v.optional(v.number()),
    // Month (UTC, "2026-11") for which the owner was already emailed about nearing the Free span limit.
    usageWarnedMonth: v.optional(v.string()),
    // Month for which the owner was already emailed that new data is paused at the Free span limit.
    usagePausedMonth: v.optional(v.string()),
    // Set by hand on Uncoil's own test projects: left out of admin totals and never given AI checks on Uncoil's model key.
    isInternalTest: v.optional(v.boolean()),
    usageReachedMonth: v.optional(v.string()),
    // Last use of the main key only. Extra keys keep their own time, and the newest of those is copied to extraKeyLastUsedAt.
    apiKeyLastUsedAt: v.optional(v.number()),
    extraKeyLastUsedAt: v.optional(v.number()),
    // When the owner was sent the one setup reminder for a project that had received no trace.
    nudgedAt: v.optional(v.number()),
    onboardingStep: v.optional(v.union(v.literal("project"), v.literal("api-key"), v.literal("install"), v.literal("waiting"), v.literal("success"))),
    onboardingDismissedAt: v.optional(v.number()),
    onboardingSdk: v.optional(v.union(v.literal("python"), v.literal("typescript"))),
    costThresholdUsd: v.optional(v.number()),
    maxDurationSeconds: v.optional(v.number()),
    maxStallMinutes: v.optional(v.number()),
    slackWebhookUrl: v.optional(v.string()),
    teamsWebhookUrl: v.optional(v.string()),
    discordWebhookUrl: v.optional(v.string()),
    redactionEnabled: v.optional(v.boolean()),
    redactionRules: v.optional(v.array(v.string())),
    retentionDays: v.optional(v.number()),
    // Days to keep experiments and their results; unset keeps them. Never more than the plan's history window.
    experimentRetentionDays: v.optional(v.number()),
    // When true, only an organization admin can change either retention window.
    retentionLocked: v.optional(v.boolean()),
    // The project's own model prices (dollars per million tokens). Ingest uses them only when a step reports no cost.
    modelPrices: v.optional(v.array(v.object({ pattern: v.string(), inputPerM: v.number(), outputPerM: v.number(), cacheReadPerM: v.optional(v.number()), cacheWritePerM: v.optional(v.number()), cacheWriteLongPerM: v.optional(v.number()), note: v.optional(v.string()) }))),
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
  })
    .index("by_clerkOrgId", ["clerkOrgId"])
    .index("by_clerkUserId", ["clerkUserId"])
    .index("by_ownerId", ["ownerId"])
    .index("by_workspacePlanOwner", ["workspacePlan.ownerId"])
    .index("by_slug", ["slug"])
    .index("by_stripeCustomerId", ["stripeCustomerId"])
    .index("by_stripeSubscriptionId", ["stripeSubscriptionId"])
    .index("by_apiKeyHash", ["apiKeyHash"])
    .index("by_isInternalTest", ["isInternalTest"]),

  // One plan per person: the paid plan and its Stripe subscription belong to the account, and every project the person owns uses it.
  billingAccounts: defineTable({
    ownerId: v.string(),
    planTier: v.optional(v.union(v.literal("free"), v.literal("pro"), v.literal("team"), v.literal("enterprise"))),
    stripeCustomerId: v.optional(v.string()),
    stripeSubscriptionId: v.optional(v.string()),
    stripeSubscriptionStatus: v.optional(v.string()),
    pastDueSince: v.optional(v.number()),
    stripePriceId: v.optional(v.string()),
    subscriptionCurrentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
    lastStripeEventAt: v.optional(v.number()),
    lastStripeEventBySubscription: v.optional(v.record(v.string(), v.number())),
    // The pastDueSince of the failed payment the person was last emailed about, so each failure sends one email.
    latePaymentEmailFor: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_ownerId", ["ownerId"])
    .index("by_stripeSubscriptionStatus", ["stripeSubscriptionStatus"])
    .index("by_stripeCustomerId", ["stripeCustomerId"])
    .index("by_stripeSubscriptionId", ["stripeSubscriptionId"]),

  // Projects deleted here. The daily job clears what is left in Stripe and trace storage, then sets finishedAt.
  // Finished rows stay for a month, so a subscription whose payment message arrives late is still recognised and stopped.
  projectDeletions: defineTable({
    deletedProjectId: v.string(),
    subscriptionIds: v.array(v.string()),
    deletedAt: v.number(),
    finishedAt: v.optional(v.number()),
  }).index("by_deletedProjectId", ["deletedProjectId"]),

  // Extra API keys of a project, beside the main key stored on the project. Only the hash is kept, as for the main key.
  // Revoking a key deletes its row; the audit log keeps the name and last four characters.
  projectApiKeys: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    hash: v.string(),
    prefix: v.string(),
    last4: v.string(),
    // Unset means full access and never expires, as on the project.
    scope: v.optional(apiKeyScopeValidator),
    expiresAt: v.optional(v.number()),
    createdAt: v.number(),
    createdBy: v.string(),
    createdByEmail: v.optional(v.string()),
    lastUsedAt: v.optional(v.number()),
  })
    .index("by_hash", ["hash"])
    .index("by_createdBy", ["createdBy"])
    .index("by_projectId", ["projectId"]),

  // Terminal sign-in (`npx @uncoil.dev/sdk login`). The key is encrypted to the CLI's own public key, so the server never keeps a usable key.
  deviceLogins: defineTable({
    deviceCodeHash: v.string(),
    userCode: v.string(),
    publicKey: v.string(),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("denied"), v.literal("consumed")),
    createdAt: v.number(),
    expiresAt: v.number(),
    newProjectName: v.optional(v.string()),
    approvedBy: v.optional(v.string()),
    projectId: v.optional(v.id("projects")),
    projectName: v.optional(v.string()),
    encryptedKey: v.optional(v.string()),
  })
    .index("by_deviceCodeHash", ["deviceCodeHash"])
    .index("by_userCode", ["userCode"])
    .index("by_expiresAt", ["expiresAt"]),

  // People whose membership of a workspace ended at some point. They need a new invitation to come back, and their
  // sign-in token's workspace is checked against their current membership.
  endedMemberships: defineTable({
    organizationId: v.string(), userId: v.string(), endedAt: v.number(),
  }).index("by_organizationId_and_userId", ["organizationId", "userId"]),

  // The workspace someone was last in, so signing in again opens it. No organizationId means their personal space.
  lastWorkspaces: defineTable({
    userId: v.string(), organizationId: v.optional(v.string()),
  }).index("by_userId", ["userId"]),

  savedViews: defineTable({
    projectId: v.id("projects"), ownerId: v.string(), name: v.string(),
    target: v.union(v.literal("traces"), v.literal("steps")), shared: v.boolean(),
    query: v.record(v.string(), v.string()), columns: v.array(v.string()), updatedAt: v.number(),
  }).index("by_projectId_and_ownerId", ["projectId", "ownerId"])
    .index("by_projectId_and_shared", ["projectId", "shared"]),

  // When a project member marked an error group (by its signature id) resolved. Rows are only ever updated.
  // `cameBackAlertedAt` is set once the group was seen again after `resolvedAt` and an alert went out; resolving
  // again clears it, so the group is watched again.
  resolvedErrorGroups: defineTable({
    projectId: v.id("projects"), signature: v.string(), resolvedAt: v.number(), resolvedBy: v.string(),
    cameBackAlertedAt: v.optional(v.number()),
  }).index("by_projectId_and_signature", ["projectId", "signature"])
    .index("by_cameBackAlertedAt", ["cameBackAlertedAt"]),

  // One AI-written cause and fix per error group, written the first time someone opens the group and kept for everyone.
  errorGroupExplanations: defineTable({
    projectId: v.id("projects"), signature: v.string(), cause: v.string(), fix: v.string(), createdAt: v.number(),
  }).index("by_projectId_and_signature", ["projectId", "signature"]),

  // When new data last reached a project, moved at most once a minute (see projectActivity.ts).
  projectActivity: defineTable({
    projectId: v.id("projects"),
    at: v.number(),
  }).index("by_projectId", ["projectId"]),

  agentRuns: defineTable({
    runId: v.string(),
    status: v.union(
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    spanCount: v.number(),
    totalCostUsd: v.number(),
    startedAt: v.string(),
    finishedAt: v.optional(v.string()),
    lastSpanAt: v.optional(v.string()),
    primaryModel: v.optional(v.string()),
    createdAt: v.optional(v.string()),
    updatedAt: v.optional(v.string()),
    projectId: v.id("projects"),
    sessionId: v.optional(v.string()),
    environment: v.optional(v.string()),
    release: v.optional(v.string()),
    // Most recent span ids counted into this run, so a span delivered twice is counted once.
    recentSpanIds: v.optional(v.array(v.string())),
    // True for runs sent by the SDK `test-trace` command; they stay listed but are left out of usage and totals.
    testTrace: v.optional(v.boolean()),
    // Which Spend Guard primitive stopped the run (cost_cap, loop_stop or kill_switch), from its guard_stop step.
    guardStop: v.optional(v.string()),
    // Error spans counted into this run. A completed run with errors recovered through a retry.
    errorCount: v.optional(v.number()),
    // Steps that failed, whatever their type, for alerts. A failed step that closes the run is counted in failedRoots.
    failedSteps: v.optional(v.number()),
    failedRoots: v.optional(v.number()),
    // Steps whose cost is not known, so totalCostUsd is only the known part.
    unknownCostSteps: v.optional(v.number()),
    // Number of the latest scheduled "a run fails" check; only that check may announce the failure.
    failureCheck: v.optional(v.number()),
    // Epoch ms at which the run became failed; cleared when it recovers. Failed-run alerts count by this time.
    failedAt: v.optional(v.number()),
    // Epoch ms at which the Failures page first marked the run's answer as possibly wrong. Alerts count by this time.
    flaggedAt: v.optional(v.number()),
    // When the step that ended last ended. Tells whether a failed step was followed by a good one.
    lastStepEndedAt: v.optional(v.string()),
    // When that same step started and its exact end in nanoseconds, to order steps that end in the same millisecond.
    lastStepStartedAt: v.optional(v.string()),
    lastStepEndedAtNano: v.optional(v.string()),
    // Epoch ms the run was last heard from, set only while the step that ended last is a failed one.
    failedStepHeardAt: v.optional(v.number()),
    // True once a step without any error arrived. Runs an SDK sampled out send only their failed steps.
    hadGoodStep: v.optional(v.boolean()),
    // True while a scheduled check is waiting to see whether the run went quiet after a failed step.
    quietCheckPending: v.optional(v.boolean()),
    // True when the run counts as failed because it went quiet after a failed step, not because it sent an error end.
    wentQuiet: v.optional(v.boolean()),
    // Epoch ms until which this run is kept past the plan's history window; set when someone keeps the run.
    keepUntil: v.optional(v.number()),
  })
    .index("by_projectId", ["projectId"])
    .index("by_runId", ["runId"])
    .index("by_projectId_and_runId", ["projectId", "runId"])
    .index("by_projectId_createdAt", ["projectId", "createdAt"])
    .index("by_projectId_status", ["projectId", "status"])
    .index("by_projectId_and_sessionId", ["projectId", "sessionId"])
    .index("by_projectId_environment_createdAt", ["projectId", "environment", "createdAt"])
    .index("by_projectId_keepUntil_createdAt", ["projectId", "keepUntil", "createdAt"]),

  // Spans saved per project in one UTC month (test traces left out), so usage meters never read run documents.
  // Written by countSpan on every span; `complete` is false while the first count of the month is built from stored runs.
  monthlySpans: defineTable({
    projectId: v.id("projects"),
    monthStart: v.string(),
    spans: v.number(),
    complete: v.boolean(),
    cursorCreatedAt: v.optional(v.string()),
    cursorCreationTime: v.optional(v.number()),
  }).index("by_projectId_and_monthStart", ["projectId", "monthStart"]),

  // Counters that alert rules read instead of run documents. One row per project, environment ("" when a run has
  // none) and five minutes, with numbers per minute (`m` is 0 to 4). Only projects that have had an alert rule. Kept 9 days.
  alertStats: defineTable({
    projectId: v.id("projects"),
    environment: v.string(),
    start: v.number(),
    minutes: v.array(v.object({ m: v.number(), runs: v.number(), failedRuns: v.number(), failedSteps: v.number(), costUsd: v.number(), maxSteps: v.number(), flaggedRuns: v.optional(v.number()) })),
    // Up to three runs behind each kind of alert, highest first.
    top: v.object({ failedRuns: topRunsValidator, failedSteps: topRunsValidator, cost: topRunsValidator, steps: topRunsValidator, flaggedRuns: v.optional(topRunsValidator) }),
  })
    .index("by_projectId_and_start_and_environment", ["projectId", "start", "environment"])
    .index("by_start", ["start"]),

  // What a project spent per UTC day and environment ("" when a run has none), for cost budgets. unknownSteps counts
  // steps whose cost is not known, so a total can say what it leaves out. Built with alertStats and kept 40 days.
  spendDays: defineTable({
    projectId: v.id("projects"),
    environment: v.string(),
    day: v.number(),
    costUsd: v.number(),
    unknownSteps: v.number(),
  })
    .index("by_projectId_and_day_and_environment", ["projectId", "day", "environment"])
    .index("by_day", ["day"]),

  // Changes to runs that are not in alertStats and spendDays yet. Each arriving step inserts one row and the next alert check
  // adds it to the counters and deletes it, so steps never wait for a shared row.
  alertEvents: defineTable({
    projectId: v.id("projects"),
    changes: v.array(v.object({
      runId: v.string(),
      environment: v.string(),
      at: v.number(),
      runs: v.optional(v.number()),
      failedRuns: v.optional(v.number()),
      flaggedRuns: v.optional(v.number()),
      failedSteps: v.optional(v.number()),
      costUsd: v.optional(v.number()),
      unknownSteps: v.optional(v.number()),
      maxSteps: v.optional(v.number()),
      durationMs: v.optional(v.number()),
      durations: v.optional(v.number()),
      // The run's place in the lists of worst runs, and whether to take it out of the failed ones.
      top: v.optional(v.object({ failedRuns: v.optional(v.number()), failedSteps: v.optional(v.number()), cost: v.optional(v.number()), steps: v.optional(v.number()), flaggedRuns: v.optional(v.number()) })),
      dropFailed: v.optional(v.boolean()),
    })),
  }).index("by_projectId", ["projectId"]),

  // How long finished runs took: per minute, how many runs per duration in milliseconds. Only slow-run rules read it.
  alertDurations: defineTable({
    projectId: v.id("projects"),
    environment: v.string(),
    start: v.number(),
    minutes: v.array(v.object({ m: v.number(), counts: v.record(v.string(), v.number()) })),
  })
    .index("by_projectId_and_start_and_environment", ["projectId", "start", "environment"])
    .index("by_start", ["start"]),

  // Projects whose alert counters are kept, and whether their stored runs are in alertStats yet. The cursor is the last run counted so far.
  alertStatsState: defineTable({
    projectId: v.id("projects"),
    // Missing on counters built before spendDays existed; those are built again.
    countsSpend: v.optional(v.boolean()),
    since: v.string(),
    complete: v.boolean(),
    cursorCreatedAt: v.optional(v.string()),
    cursorCreationTime: v.optional(v.number()),
  }).index("by_projectId", ["projectId"]),

  // One small row per kept run, so counting and listing kept runs never reads the large run documents.
  // Mirrors agentRuns.keepUntil; keptRuns.keepRun writes both and the daily purge clears lapsed ones.
  keptRuns: defineTable({
    projectId: v.id("projects"),
    runId: v.string(),
    keepUntil: v.number(),
  })
    .index("by_projectId_and_keepUntil", ["projectId", "keepUntil"])
    .index("by_projectId_and_runId", ["projectId", "runId"]),

  sessions: defineTable({
    projectId: v.id("projects"),
    sessionId: v.string(),
    endUserId: v.optional(v.string()),
    environment: v.optional(v.string()),
    release: v.optional(v.string()),
    traceName: v.optional(v.string()),
    tags: v.array(v.string()),
    firstSeenAt: v.string(),
    lastSeenAt: v.string(),
    traceCount: v.number(),
    spanCount: v.number(),
    totalCostUsd: v.number(),
    latestStatus: v.union(
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    // Most recent span ids counted into this session, so a span delivered twice is counted once.
    recentSpanIds: v.optional(v.array(v.string())),
  })
    .index("by_projectId_and_sessionId", ["projectId", "sessionId"])
    .index("by_projectId_and_lastSeenAt", ["projectId", "lastSeenAt"]),

  alerts: defineTable({
    runId: v.string(),
    type: v.string(), // 'run_failed' | 'cost_exceeded' | 'duration_exceeded'
    message: v.string(),
    triggeredAt: v.string(), // ISO 8601 UTC
    state: v.optional(v.union(v.literal("active"), v.literal("resolved"), v.literal("muted"))),
    readAt: v.optional(v.number()),
    projectId: v.id("projects"),
    ruleId: v.optional(v.id("alertRules")),
    // Set when the alert was recorded but nobody was messaged because the rule was snoozed or quiet hours were on.
    silencedBy: v.optional(v.union(v.literal("snoozed"), v.literal("quiet_hours"))),
    resolvedAt: v.optional(v.number()),
    // For run_failed: the run's failure check (agentRuns.failureCheck) this alert is waiting to post for.
    failureCheck: v.optional(v.number()),
  })
    .index("by_projectId", ["projectId"])
    .index("by_runId", ["runId"])
    .index("by_projectId_and_runId", ["projectId", "runId"])
    .index("by_ruleId", ["ruleId"])
    .index("by_state_and_triggeredAt", ["state", "triggeredAt"]),

  // Rules that Uncoil checks on a schedule (convex/crons.ts). A breach opens an alert and emails `emailTo`.
  alertRules: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    metric: v.union(
      v.literal("failed_runs"),
      v.literal("failed_steps"),
      v.literal("cost_usd"),
      v.literal("slow_p95_seconds"),
      v.literal("minutes_without_runs"),
      v.literal("max_steps_per_run"),
      v.literal("failed_runs_change_pct"),
      v.literal("cost_change_pct"),
      v.literal("flagged_runs"),
    ),
    threshold: v.number(),
    windowMinutes: v.number(),
    // The rule only fires when at least this many runs started inside the window.
    minRuns: v.optional(v.number()),
    environment: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    emailTo: v.array(v.string()),
    slackUrl: v.optional(v.string()),
    webhookUrl: v.optional(v.string()),
    // Shared secret chosen by the owner; webhook posts carry an HMAC signature made with it. Never sent back to the browser.
    webhookSecret: v.optional(v.string()),
    // Whether messages carry the error text of failed runs. Missing means no: nobody chose it for that rule.
    includeError: v.optional(v.boolean()),
    enabled: v.boolean(),
    // While this is in the future the rule still records alerts but sends no email, Slack or webhook.
    snoozedUntil: v.optional(v.number()),
    state: v.union(v.literal("ok"), v.literal("firing")),
    lastValue: v.optional(v.number()),
    lastCheckedAt: v.optional(v.number()),
    lastFiredAt: v.optional(v.number()),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_enabled", ["enabled"]),

  // Daily window (project-wide) when alert messages are held back. Alerts are still recorded in history.
  alertQuietHours: defineTable({
    projectId: v.id("projects"),
    enabled: v.boolean(),
    startMinute: v.number(), // minutes after midnight in `timezone`, 0-1439
    endMinute: v.number(),
    timezone: v.string(), // IANA name, e.g. Europe/Berlin
    updatedAt: v.number(),
  }).index("by_projectId", ["projectId"]),

  // One row per Slack or webhook send for an alert rule (fired, back to normal, or a test), so the dashboard can show what happened. Trimmed to the newest 20 per rule.
  alertDeliveries: defineTable({
    projectId: v.id("projects"),
    ruleId: v.id("alertRules"),
    channel: v.union(v.literal("slack"), v.literal("webhook")),
    kind: v.union(v.literal("fired"), v.literal("resolved"), v.literal("test")),
    ok: v.boolean(),
    status: v.optional(v.number()),
    error: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_ruleId", ["ruleId"])
    .index("by_projectId", ["projectId"]),

  automations: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    eventSource: v.string(),
    actionType: v.string(),
    destination: v.string(),
    active: v.boolean(),
    lastFiredAt: v.optional(v.number()),
    lastStatus: v.optional(v.union(v.literal("ok"), v.literal("failed"))),
    lastError: v.optional(v.string()),
    fireCount: v.optional(v.number()),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_name", ["projectId", "name"]),

  dashboardConfigs: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    isDefault: v.boolean(),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_name", ["projectId", "name"]),

  dashboardWidgets: defineTable({
    dashboardId: v.id("dashboardConfigs"),
    projectId: v.id("projects"),
    widgetType: v.string(),
    position: v.number(),
    // Settings of a "custom" chart: what it measures, how it is drawn, which runs it counts.
    config: v.optional(widgetConfigValidator),
    // Place on the 12-column board; missing until someone drags or resizes the tile.
    layout: v.optional(widgetLayoutValidator),
    createdAt: v.number(),
  })
    .index("by_dashboardId", ["dashboardId"])
    .index("by_projectId", ["projectId"]),

  comments: defineTable({
    spanId: v.string(), // Tinybird spanId
    projectId: v.id("projects"),
    runId: v.string(),
    userId: v.string(),
    userName: v.string(),
    content: v.string(),
    createdAt: v.number(),
  })
    .index("by_spanId", ["spanId"])
    .index("by_runId", ["runId"])
    .index("by_projectId", ["projectId"])
    .index("by_projectId_spanId", ["projectId", "spanId"])
    .index("by_projectId_runId", ["projectId", "runId"]),

  sharedTraces: defineTable({
    projectId: v.id("projects"),
    runId: v.string(),
    token: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
    revokedAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    hideContent: v.optional(v.boolean()),
    /** Leaves cost and token counts off the public page. */
    hideCost: v.optional(v.boolean()),
  })
    .index("by_token", ["token"])
    .index("by_projectId_and_runId", ["projectId", "runId"])
    .index("by_projectId", ["projectId"]),

  analyticsStatsCache: defineTable({
    projectId: v.id("projects"),
    rangeDays: v.number(),
    dailyCosts: v.array(v.object({
      day: v.string(),
      totalCostUsd: v.number(),
      spanCount: v.number(),
    })),
    modelCosts: v.array(v.object({
      modelId: v.string(),
      totalCostUsd: v.number(),
      unknownCostSteps: v.optional(v.number()),
      spanCount: v.number(),
      avgLatencyMs: v.optional(v.number()),
      p50LatencyMs: v.optional(v.number()),
      p75LatencyMs: v.optional(v.number()),
      p90LatencyMs: v.optional(v.number()),
      p95LatencyMs: v.optional(v.number()),
      p99LatencyMs: v.optional(v.number()),
    })),
    toolCosts: v.optional(v.array(v.object({
      toolName: v.string(),
      totalCostUsd: v.number(),
      unknownCostSteps: v.optional(v.number()),
      spanCount: v.number(),
      avgLatencyMs: v.optional(v.number()),
    }))),
    userCosts: v.optional(v.array(v.object({
      endUserId: v.string(),
      totalCostUsd: v.number(),
      totalTokens: v.number(),
      spanCount: v.number(),
      avgLatencyMs: v.optional(v.number()),
    }))),
    updatedAt: v.number(),
    source: v.string(),
    lastManualRefreshAt: v.optional(v.number()),
  })
    .index("by_projectId_and_rangeDays", ["projectId", "rangeDays"]),

  runSpanCache: defineTable({
    projectId: v.id("projects"),
    runId: v.string(),
    spans: v.array(v.object({
      spanId: v.string(),
      runId: v.string(),
      projectId: v.string(),
      spanType: v.string(),
      input: v.string(),
      output: v.string(),
      attachments: v.optional(v.string()),
      latencyMs: v.number(),
      costUsd: v.number(),
      modelId: v.string(),
      toolName: v.string(),
      parentSpanId: v.string(),
      metadata: v.any(),
      inputTokens: v.optional(v.number()),
      outputTokens: v.optional(v.number()),
      ttftMs: v.optional(v.number()),
      retryCount: v.optional(v.number()),
      errorType: v.optional(v.string()),
      errorMessage: v.optional(v.string()),
      isStreamChunk: v.optional(v.boolean()),
      streamSequence: v.optional(v.number()),
      streamFinal: v.optional(v.boolean()),
      payloadFormat: v.optional(v.string()),
      stackTrace: v.optional(v.string()),
      timedOut: v.optional(v.boolean()),
      timeoutMs: v.optional(v.number()),
      createdAt: v.string(),
    })),
    runStatus: v.optional(v.union(
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    )),
    updatedAt: v.number(),
    source: v.string(),
    lastManualRefreshAt: v.optional(v.number()),
  })
    .index("by_projectId_and_runId", ["projectId", "runId"])
    .index("by_projectId_and_updatedAt", ["projectId", "updatedAt"]),

  tinybirdReadBudget: defineTable({
    day: v.string(),
    readCount: v.number(),
    updatedAt: v.number(),
  }).index("by_day", ["day"]),

  // Spending limits per calendar week or month. Warns once at `warnAtPercent` and once when the limit is passed.
  costBudgets: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    period: v.union(v.literal("week"), v.literal("month")),
    limitUsd: v.number(),
    warnAtPercent: v.number(),
    environment: v.optional(v.string()),
    emailTo: v.array(v.string()),
    slackUrl: v.optional(v.string()),
    webhookUrl: v.optional(v.string()),
    enabled: v.boolean(),
    warnedPeriod: v.optional(v.string()),
    overPeriod: v.optional(v.string()),
    lastSpend: v.optional(v.number()),
    lastCheckedAt: v.optional(v.number()),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_enabled", ["enabled"]),

  // Last failed-run email per project, so the owner gets at most one an hour, and how many went out on `day` (UTC) for the owner's daily limit.
  failureEmails: defineTable({
    projectId: v.id("projects"),
    sentAt: v.number(),
    day: v.optional(v.string()),
    sentToday: v.optional(v.number()),
  }).index("by_projectId", ["projectId"]),

  // Owners who unsubscribed from an email kind. A row means "do not send"; the id is the Better Auth user id.
  emailOptOuts: defineTable({
    ownerId: v.string(),
    scope: v.union(v.literal("setup"), v.literal("alerts")),
    createdAt: v.number(),
  }).index("by_ownerId_scope", ["ownerId", "scope"]),

  // People who got the one reminder that their account has no project. A row means "never again"; the id is the Better Auth user id.
  accountNudges: defineTable({
    ownerId: v.string(),
    sentAt: v.number(),
  }).index("by_ownerId", ["ownerId"]),

  // Month (UTC, "2026-11") in which a Free account was last emailed that it hit the daily span limit. One row per account, so deleting a project never brings a second email.
  dayLimitEmails: defineTable({
    ownerId: v.string(),
    month: v.string(),
  }).index("by_ownerId", ["ownerId"]),

  // One weekly email (and optional Slack post) per project, sent Monday morning UTC.
  weeklySummaries: defineTable({
    projectId: v.id("projects"),
    enabled: v.boolean(),
    emailTo: v.array(v.string()),
    slackUrl: v.optional(v.string()),
    lastSentWeek: v.optional(v.string()),
    // When to send, in UTC. Day 0 is Monday. Missing means Monday 08:00.
    sendDay: v.optional(v.number()),
    sendHour: v.optional(v.number()),
    lastTestAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_enabled", ["enabled"]),

  costCounters: defineTable({
    projectId: v.id("projects"),
    period: v.string(), // "run:{runId}" or "day:{YYYY-MM-DD}"
    costUsd: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId_and_period", ["projectId", "period"])
    .index("by_updatedAt", ["updatedAt"]),

  guardHalts: defineTable({
    projectId: v.id("projects"),
    scope: v.union(v.literal("run"), v.literal("agent"), v.literal("project")),
    target: v.string(), // run id, agent name, or "" for the whole project
    reason: v.string(),
    createdAt: v.number(),
  })
    .index("by_projectId_and_scope_and_target", ["projectId", "scope", "target"]),

  fixes: defineTable({
    projectId: v.id("projects"),
    fingerprint: v.string(),
    note: v.string(),
    runId: v.optional(v.string()),
    release: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_projectId_and_fingerprint", ["projectId", "fingerprint"]),

  prompts: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    type: v.union(v.literal("text"), v.literal("chat")),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_name", ["projectId", "name"]),

  promptVersions: defineTable({
    promptId: v.id("prompts"),
    projectId: v.id("projects"),
    version: v.optional(v.number()),
    content: v.string(),
    variables: v.array(v.string()),
    labels: v.array(v.string()),
    model: v.optional(v.string()),
    /** A short note on what changed in this version, like a commit message. */
    commitMessage: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_promptId", ["promptId"])
    .index("by_projectId", ["projectId"])
    .index("by_promptId_and_version", ["promptId", "version"]),

  promptTraceLinks: defineTable({
    projectId: v.id("projects"),
    promptId: v.id("prompts"),
    promptVersionId: v.id("promptVersions"),
    traceId: v.string(),
    spanId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_promptVersionId", ["promptVersionId"])
    .index("by_projectId", ["projectId"])
    .index("by_traceId", ["projectId", "traceId"]),

  datasets: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    version: v.optional(v.number()),
    access: v.optional(v.union(v.literal("project"), v.literal("restricted"))),
    allowedUserIds: v.optional(v.array(v.string())),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_name", ["projectId", "name"]),

  datasetItems: defineTable({
    projectId: v.id("projects"),
    datasetId: v.id("datasets"),
    traceId: v.optional(v.string()),
    input: v.string(),
    expectedOutput: v.optional(v.string()),
    metadata: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("by_datasetId", ["datasetId"])
    .index("by_projectId", ["projectId"])
    .index("by_datasetId_and_traceId", ["datasetId", "traceId"]),

  scores: defineTable({
    projectId: v.id("projects"),
    traceId: v.optional(v.string()),
    spanId: v.optional(v.string()),
    datasetItemId: v.optional(v.id("datasetItems")),
    name: v.string(),
    value: v.union(v.number(), v.boolean(), v.string()),
    dataType: v.union(v.literal("numeric"), v.literal("boolean"), v.literal("categorical"), v.literal("text")),
    source: v.union(v.literal("human"), v.literal("llm"), v.literal("code"), v.literal("user")),
    comment: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_traceId", ["projectId", "traceId"])
    .index("by_projectId_traceId_createdBy", ["projectId", "traceId", "createdBy"])
    .index("by_datasetItemId", ["datasetItemId"]),

  annotations: defineTable({
    projectId: v.id("projects"),
    traceId: v.string(),
    spanId: v.optional(v.string()),
    status: v.union(v.literal("queued"), v.literal("in_review"), v.literal("completed")),
    assignee: v.optional(v.string()),
    label: v.optional(v.string()),
    labels: v.optional(v.array(v.string())),
    notes: v.optional(v.string()),
    confidence: v.optional(v.number()),
    assignedAt: v.optional(v.number()),
    assignmentMethod: v.optional(v.union(v.literal("manual"), v.literal("round_robin"), v.literal("least_loaded"))),
    agreementGroupId: v.optional(v.string()),
    adjudicatedBy: v.optional(v.string()),
    /** The last person who edited the item; unset when only the check that made it wrote to it. */
    updatedBy: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
    // When the item last joined the waiting line. Rows from before this field have none and sort first.
    queuedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_status", ["projectId", "status"])
    .index("by_projectId_and_status_and_queuedAt", ["projectId", "status", "queuedAt"])
    .index("by_projectId_and_traceId", ["projectId", "traceId"]),

  annotationReviews: defineTable({
    projectId: v.id("projects"),
    annotationId: v.id("annotations"),
    reviewerId: v.string(),
    reviewerName: v.string(),
    label: v.optional(v.string()),
    score: v.optional(v.number()),
    notes: v.optional(v.string()),
    status: v.union(v.literal("assigned"), v.literal("submitted")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_annotationId", ["annotationId"])
    .index("by_projectId", ["projectId"])
    .index("by_annotationId_and_reviewerId", ["annotationId", "reviewerId"]),

  evaluators: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    type: v.union(v.literal("code"), v.literal("llm_judge")),
    criteria: v.string(),
    active: v.boolean(),
    // Set when someone switches the evaluator off; cleared when it is switched back on.
    deactivatedAt: v.optional(v.number()),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_name", ["projectId", "name"]),

  // "Your setup broke" notices: one row per problem. Closed automatically when the problem goes away.
  setupNotices: defineTable({
    projectId: v.id("projects"),
    kind: v.union(v.literal("export_failed"), v.literal("evaluator_off"), v.literal("no_data"), v.literal("feedback_dropped")),
    // Which thing is broken (automation or evaluator id); empty for the project-wide notices.
    subject: v.string(),
    message: v.string(),
    createdAt: v.number(),
    emailedAt: v.optional(v.number()),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_kind_subject", ["projectId", "kind", "subject"]),

  experiments: defineTable({
    projectId: v.id("projects"),
    datasetId: v.id("datasets"),
    promptId: v.optional(v.id("prompts")),
    promptVersionId: v.optional(v.id("promptVersions")),
    suiteId: v.optional(v.id("evaluationSuites")),
    name: v.string(),
    model: v.optional(v.string()),
    status: v.union(v.literal("draft"), v.literal("running"), v.literal("completed"), v.literal("failed")),
    createdBy: v.string(),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_createdAt", ["projectId", "createdAt"])
    .index("by_datasetId", ["datasetId"]),

  experimentResults: defineTable({
    projectId: v.id("projects"),
    experimentId: v.id("experiments"),
    datasetItemId: v.id("datasetItems"),
    output: v.string(),
    traceId: v.optional(v.string()),
    latencyMs: v.optional(v.number()),
    costUsd: v.optional(v.number()),
    score: v.optional(v.number()),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_experimentId", ["experimentId"])
    .index("by_projectId", ["projectId"]),

  evaluatorVersions: defineTable({
    projectId: v.id("projects"),
    evaluatorId: v.id("evaluators"),
    version: v.number(),
    config: v.object({
      target: v.union(v.literal("trace"), v.literal("span"), v.literal("dataset_item")),
      scoreType: v.union(v.literal("boolean"), v.literal("numeric"), v.literal("categorical"), v.literal("text")),
      prompt: v.optional(v.string()),
      model: v.optional(v.string()),
      rule: v.optional(v.string()),
      categories: v.optional(v.array(v.string())),
      minScore: v.optional(v.number()),
      maxScore: v.optional(v.number()),
      sampleRate: v.number(),
      enabledOnline: v.boolean(),
      trigger: v.optional(v.object({
        when: v.union(v.literal("every"), v.literal("failed"), v.literal("run_end")),
        modelContains: v.optional(v.string()),
        dailyLimit: v.optional(v.number()),
      })),
      template: v.optional(v.union(v.literal("groundedness"), v.literal("toxicity"), v.literal("pii"), v.literal("jailbreak"), v.literal("prompt_injection"), v.literal("policy"), v.literal("looks_wrong"))),
    }),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_evaluatorId", ["evaluatorId"])
    .index("by_projectId", ["projectId"]),

  evaluationSuites: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    datasetId: v.id("datasets"),
    evaluatorIds: v.array(v.id("evaluators")),
    baselineExperimentId: v.optional(v.id("experiments")),
    minScore: v.optional(v.number()),
    maxRegressionRate: v.optional(v.number()),
    active: v.boolean(),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_datasetId", ["datasetId"]),

  evaluationJobs: defineTable({
    projectId: v.id("projects"),
    suiteId: v.optional(v.id("evaluationSuites")),
    mode: v.union(v.literal("online"), v.literal("offline"), v.literal("preview")),
    status: v.union(v.literal("queued"), v.literal("running"), v.literal("completed"), v.literal("partial"), v.literal("failed"), v.literal("cancelled")),
    traceId: v.optional(v.string()),
    prompt: v.optional(v.string()),
    model: v.optional(v.string()),
    promptVersionId: v.optional(v.id("promptVersions")),
    itemCount: v.number(),
    completedCount: v.number(),
    failedCount: v.number(),
    error: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_status", ["projectId", "status"])
    .index("by_traceId", ["traceId"])
    .index("by_projectId_and_traceId", ["projectId", "traceId"]),

  evaluationResults: defineTable({
    projectId: v.id("projects"),
    jobId: v.id("evaluationJobs"),
    evaluatorId: v.id("evaluators"),
    evaluatorVersion: v.number(),
    traceId: v.optional(v.string()),
    spanId: v.optional(v.string()),
    datasetItemId: v.optional(v.id("datasetItems")),
    value: v.union(v.number(), v.boolean(), v.string()),
    dataType: v.union(v.literal("boolean"), v.literal("numeric"), v.literal("categorical"), v.literal("text")),
    status: v.union(v.literal("passed"), v.literal("failed"), v.literal("error"), v.literal("skipped")),
    explanation: v.optional(v.string()),
    latencyMs: v.optional(v.number()),
    costUsd: v.optional(v.number()),
    error: v.optional(v.string()),
    dedupeKey: v.optional(v.string()),
    // Where the graded step belongs, saved while a monitor measures by it. Tags can be several.
    groups: v.optional(v.object({ environment: v.optional(v.string()), model: v.optional(v.string()), prompt_version: v.optional(v.string()), tag: v.optional(v.array(v.string())) })),
    runAt: v.optional(v.number()), // last step of the graded run; monitors leave out grades given to runs from before their window
    createdAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_jobId", ["jobId"])
    .index("by_projectId_and_traceId", ["projectId", "traceId"])
    .index("by_evaluatorId", ["evaluatorId"])
    .index("by_dedupeKey", ["dedupeKey"]),

  // AI checks a project has used per UTC day; only kept for plans with a daily limit.
  aiCheckUsage: defineTable({
    projectId: v.id("projects"),
    ownerId: v.optional(v.string()), // the project's owner that day; the row outlives a deleted project until that day (UTC) is over, so a remade project does not start over
    day: v.string(),
    used: v.number(),
    // What the project's own prompts cost that day in millionths of a dollar, including open reservations; see FREE_DAILY_AI_USD.
    promptsMicroUsd: v.optional(v.number()),
    testsMicroUsd: v.optional(v.number()),
    // Checks given back that day after a call that may have cost Uncoil money although no answer came; see UNANSWERED_CHECKS_PER_DAY.
    returned: v.optional(v.number()),
  })
    .index("by_projectId_and_day", ["projectId", "day"])
    .index("by_ownerId_and_day", ["ownerId", "day"]),

  // AI checks a paid project has used on Uncoil's model key per UTC month, against its included checks plus level.
  aiCheckMonthlyUsage: defineTable({
    projectId: v.id("projects"),
    month: v.string(),
    used: v.number(),
    // Set once the owner was emailed this month, so each notice goes out once.
    warnedAt80: v.optional(v.boolean()),
    warnedEmpty: v.optional(v.boolean()),
  }).index("by_projectId_and_month", ["projectId", "month"]),

  // AI checks run on Uncoil's model key per project and UTC day, by kind, for the Billing usage chart. Kept counters, so the page never scans results.
  aiCheckDaily: defineTable({
    projectId: v.id("projects"),
    day: v.string(),
    judge: v.number(),
    tests: v.number(),
  }).index("by_projectId_and_day", ["projectId", "day"]),

  // Prepaid AI check packs. Spent after the plan's own checks run out, soonest expiry first; never billed after use.
  aiCheckTopups: defineTable({
    projectId: v.id("projects"),
    checks: v.number(),
    remaining: v.number(),
    kept: v.optional(v.number()), // set by a refund: how many of the checks the kept part of the payment covers
    owed: v.optional(v.number()), // checks used beyond `kept` at the refund; a check given back pays this off before it can be used again
    createdAt: v.number(),
    expiresAt: v.number(),
    stripeCheckoutSessionId: v.optional(v.string()),
    stripePaymentIntentId: v.optional(v.string()),
  })
    .index("by_projectId_and_expiresAt", ["projectId", "expiresAt"])
    .index("by_stripeCheckoutSessionId", ["stripeCheckoutSessionId"])
    .index("by_stripePaymentIntentId", ["stripePaymentIntentId"]),

  // What all AI use on Uncoil's model key has cost per UTC month, in millionths of a dollar, including open reservations.
  aiCheckBudget: defineTable({
    month: v.string(),
    microUsd: v.optional(v.number()),
    failures: v.optional(v.number()), // server errors of the AI service in a row, across all projects
    downUntil: v.optional(v.number()), // no calls until then, after several of those
    returnedMicroUsd: v.optional(v.number()), // no longer written; rows from an earlier version can still have it
    used: v.optional(v.number()), // a count of checks, on months from before the budget was kept in money
  }).index("by_month", ["month"]),

  // How much of that month each account has used: the project owner's id, or "site" for the chat on the public website.
  aiAccountBudget: defineTable({
    month: v.string(),
    account: v.string(),
    microUsd: v.number(),
  }).index("by_month_and_account", ["month", "account"]),

  // AI calls that are still running: the money set aside for them, and the AI check to give back when no answer comes.
  // The row goes when the call ends, so a call is settled and a check given back only once.
  aiBudgetHolds: defineTable({
    month: v.string(),
    microUsd: v.number(),
    account: v.optional(v.string()), // whose share it counts toward; unset on calls that began before shares
    daily: v.optional(v.object({ projectId: v.id("projects"), day: v.string(), use: v.union(v.literal("prompts"), v.literal("tests")) })), // set when the call also counts toward that project's day
    check: v.optional(v.object({
      projectId: v.id("projects"),
      day: v.string(),
      kind: v.union(v.literal("judge"), v.literal("tests")),
      from: v.union(v.literal("free"), v.literal("month"), v.literal("unlimited"), v.id("aiCheckTopups")), // where the check was taken from
    })),
  }),

  evaluationMonitors: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    evaluatorId: v.optional(v.id("evaluators")),
    scoreName: v.string(),
    aggregation: v.union(v.literal("failure_rate"), v.literal("average"), v.literal("count"), v.literal("categorical_rate")),
    threshold: v.number(),
    recoveryThreshold: v.optional(v.number()),
    windowMinutes: v.number(),
    minSamples: v.number(),
    severity: v.union(v.literal("info"), v.literal("warning"), v.literal("critical")),
    groupBy: v.optional(v.union(v.literal("model"), v.literal("prompt_version"), v.literal("environment"), v.literal("tag"))),
    active: v.boolean(),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_active", ["projectId", "active"]),

  resilienceRuns: defineTable({
    projectId: v.id("projects"),
    status: v.union(v.literal("running"), v.literal("completed"), v.literal("failed")),
    iterations: v.number(),
    failureMix: v.record(v.string(), v.number()),
    policySnapshot: v.object({
      enforcementMode: v.union(v.literal("observe"), v.literal("enforce")),
      fallbackChain: v.array(v.string()),
      maxCostPerRun: v.optional(v.number()),
      maxCostPerDay: v.optional(v.number()),
      latencyBudgetMs: v.optional(v.number()),
      retryPolicy: v.object({
        maxAttempts: v.number(),
        backoffMs: v.number(),
        backoffMultiplier: v.number(),
        retryableErrors: v.array(v.string()),
      }),
    }),
    successCount: v.number(),
    failOpenCount: v.number(),
    blockedCount: v.number(),
    error: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_projectId", ["projectId"]),

  resilienceIterations: defineTable({
    projectId: v.id("projects"),
    runId: v.id("resilienceRuns"),
    iteration: v.number(),
    model: v.string(),
    failureMode: v.union(v.literal("success"), v.literal("timeout"), v.literal("429"), v.literal("500"), v.literal("cost_overrun")),
    success: v.boolean(),
    latencyMs: v.number(),
    attempts: v.number(),
    blocked: v.optional(v.boolean()),
    fallbackReason: v.optional(v.string()),
    failOpen: v.optional(v.boolean()),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_runId", ["runId"])
    .index("by_projectId", ["projectId"]),

  evaluationMonitorState: defineTable({
    projectId: v.id("projects"),
    monitorId: v.id("evaluationMonitors"),
    group: v.optional(v.string()), // the environment, model, prompt version or tag this row is about; unset for scores without one
    breached: v.boolean(),
    measured: v.number(),
    sampleCount: v.number(),
    told: v.optional(v.boolean()), // a message went out for the crossing that is open now
    alertedAt: v.optional(v.number()), // last crossing message, for the cooldown
    updatedAt: v.number(),
  })
    .index("by_monitorId_and_group", ["monitorId", "group"])
    .index("by_monitorId_and_told", ["monitorId", "told"])
    .index("by_projectId", ["projectId"]),

  evaluationFeedback: defineTable({
    projectId: v.id("projects"),
    traceId: v.string(),
    spanId: v.optional(v.string()),
    kind: v.union(v.literal("thumb"), v.literal("star"), v.literal("text")),
    value: v.union(v.number(), v.boolean(), v.string()),
    reason: v.optional(v.string()),
    comment: v.optional(v.string()),
    endUserId: v.optional(v.string()),
    dedupeKey: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_traceId", ["projectId", "traceId"])
    .index("by_dedupeKey", ["dedupeKey"]),

  // How much feedback of a project waits for its run. Split over many rows so parallel agents rarely write the same one.
  waitingFeedback: defineTable({
    projectId: v.id("projects"),
    shard: v.number(),
    count: v.number(),
  }).index("by_projectId_and_shard", ["projectId", "shard"]),

  leadSubmissions: defineTable({
    name: v.string(),
    email: v.string(),
    company: v.optional(v.string()),
    intent: v.string(),
    role: v.optional(v.string()),
    useCase: v.optional(v.string()),
    stack: v.optional(v.string()),
    message: v.optional(v.string()),
    preferredTime: v.optional(v.string()),
    marketingConsent: v.boolean(),
    sourcePath: v.string(),
    campaign: v.optional(v.string()),
    dedupeKey: v.optional(v.string()),
    // Hashed sender IP, used only to throttle repeat submissions.
    sourceKey: v.optional(v.string()),
    status: v.union(v.literal("new"), v.literal("contacted"), v.literal("qualified"), v.literal("converted"), v.literal("closed"), v.literal("spam")),
    assignedTo: v.optional(v.string()),
    // Optional for backwards compatibility with submissions created before delivery tracking was added.
    internalEmailStatus: v.optional(v.union(v.literal("pending"), v.literal("sent"), v.literal("failed"), v.literal("skipped"))),
    acknowledgementEmailStatus: v.optional(v.union(v.literal("pending"), v.literal("sent"), v.literal("failed"))),
    emailError: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_status", ["status"])
    .index("by_intent", ["intent"])
    .index("by_email", ["email"])
    .index("by_company", ["company"])
    .index("by_dedupeKey", ["dedupeKey"])
    .index("by_sourceKey", ["sourceKey", "createdAt"]),

  leadNotes: defineTable({
    leadId: v.id("leadSubmissions"),
    author: v.string(),
    body: v.string(),
    createdAt: v.number(),
  }).index("by_leadId", ["leadId"]),

  // Every change made from the admin, append-only: no function updates or deletes these rows.
  adminAuditLog: defineTable({
    actorEmail: v.string(),
    action: v.string(),
    targetType: v.string(),
    targetId: v.string(),
    summary: v.string(),
    before: v.optional(v.string()),
    after: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_createdAt", ["createdAt"]),

  // Admin authenticator-app setup, one row per admin email. The setup key never leaves the backend
  // after it is shown once. Five wrong codes lock code entry for 15 minutes.
  adminTwoStep: defineTable({
    email: v.string(),
    secret: v.string(),
    confirmedAt: v.optional(v.number()),
    failures: v.number(),
    lockedUntil: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_email", ["email"]),

  // A passed admin code, valid for one sign-in session for 12 hours.
  adminStepUps: defineTable({
    email: v.string(),
    sessionId: v.string(),
    expiresAt: v.number(),
  }).index("by_sessionId", ["sessionId"]),

  leadIdempotency: defineTable({
    key: v.string(),
    leadId: v.id("leadSubmissions"),
    createdAt: v.number(),
  }).index("by_key", ["key"]),

  notificationPreferences: defineTable({
    userKey: v.string(),
    operational: v.boolean(),
    product: v.boolean(),
    updatedAt: v.number(),
  }).index("by_userKey", ["userKey"]),

  // The optional "What do you want to fix?" answer from onboarding. One row per person.
  onboardingAnswers: defineTable({
    userId: v.string(),
    email: v.optional(v.string()),
    name: v.optional(v.string()),
    answer: v.string(),
    createdAt: v.number(),
  }).index("by_userId", ["userId"]).index("by_createdAt", ["createdAt"]),

  // Per person: the "Help us out?" answers after the first trace and the "Did that help?" rating after the first fix.
  userFeedback: defineTable({
    userId: v.string(),
    email: v.optional(v.string()),
    name: v.optional(v.string()),
    heardFrom: v.optional(v.string()),
    building: v.optional(v.string()),
    teamSize: v.optional(v.string()),
    surveyStatus: v.optional(v.union(v.literal("answered"), v.literal("skipped"))),
    surveySkips: v.number(),
    surveyAt: v.optional(v.number()),
    firstFixAt: v.optional(v.number()),
    fixHelped: v.optional(v.boolean()),
    fixComment: v.optional(v.string()),
    fixRatedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]).index("by_updatedAt", ["updatedAt"]),

  // One row per address already welcomed, so the welcome email is never sent twice.
  welcomeEmails: defineTable({
    email: v.string(),
    sentAt: v.number(),
  }).index("by_email", ["email"]),

  // Named score types: allowed values and what counts as a pass. Scores without a config still work as before.
  scoreConfigs: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    dataType: v.union(v.literal("numeric"), v.literal("boolean"), v.literal("categorical")),
    description: v.optional(v.string()),
    min: v.optional(v.number()),
    max: v.optional(v.number()),
    categories: v.optional(v.array(v.string())),
    passThreshold: v.optional(v.number()),
    passCategories: v.optional(v.array(v.string())),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_name", ["projectId", "name"]),

  // Model provider keys the project brings itself. The key is encrypted by the web server before it reaches Convex; only the server can read it back.
  llmConnections: defineTable({
    projectId: v.id("projects"),
    label: v.string(),
    provider: v.string(),
    baseUrl: v.string(),
    defaultModel: v.optional(v.string()),
    ciphertext: v.string(),
    keyLast4: v.string(),
    isDefault: v.boolean(),
    lastTestedAt: v.optional(v.number()),
    lastTestOk: v.optional(v.boolean()),
    lastTestMessage: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_projectId", ["projectId"]),

  auditLogs: defineTable({
    projectId: v.id("projects"),
    actorId: v.string(),
    actorEmail: v.optional(v.string()),
    action: v.string(),
    resource: v.string(),
    summary: v.string(),
    metadata: v.optional(v.record(v.string(), v.string())),
    createdAt: v.number(),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_createdAt", ["projectId", "createdAt"]),

  sandboxWorkspaces: defineTable({
    userKey: v.string(),
    fixtureVersion: v.string(),
    scenarioId: v.string(),
    dismissedAlertIds: v.array(v.string()),
    updatedAt: v.number(),
  }).index("by_userKey", ["userKey"]),

  // One-off paid agent health report. One row per Stripe checkout session; the report is stored as JSON text.
  healthReports: defineTable({
    token: v.string(),
    stripeSessionId: v.string(),
    email: v.optional(v.string()),
    reportJson: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_token", ["token"])
    .index("by_stripeSessionId", ["stripeSessionId"]),

  // One stored topic map per project; topics and per-run summaries live in their own tables.
  topicMaps: defineTable({
    projectId: v.id("projects"),
    filters: v.record(v.string(), v.string()),
    facets: v.array(v.string()),
    sampleRate: v.number(),
    status: v.union(
      v.literal("building"),
      v.literal("ready"),
      v.literal("failed"),
      v.literal("paused"),
    ),
    builtAt: v.number(),
    // Plain-language note: why the map is paused, or how many more traces it needs.
    message: v.optional(v.string()),
    // Live maps are rebuilt every day.
    live: v.optional(v.boolean()),
  }).index("by_projectId", ["projectId"]),

  topics: defineTable({
    projectId: v.id("projects"),
    facet: v.string(),
    name: v.string(),
    description: v.string(),
    count: v.number(),
    share: v.number(),
    sampleRunIds: v.array(v.string()),
  }).index("by_projectId", ["projectId"]),

  // Per-run facet summaries, kept across topic rebuilds so a run is summarized once.
  traceSummaries: defineTable({
    projectId: v.id("projects"),
    runId: v.string(),
    intent: v.string(),
    sentiment: v.string(),
    outcome: v.string(),
    issues: v.array(v.string()),
  })
    .index("by_projectId", ["projectId"])
    .index("by_projectId_and_runId", ["projectId", "runId"]),

  // A workspace that lets people with a confirmed email on its company domain join as members. One row per workspace.
  orgDomainJoins: defineTable({
    organizationId: v.string(),
    domain: v.string(),
    enabledBy: v.string(),
    enabledAt: v.number(),
  })
    .index("by_organizationId", ["organizationId"])
    .index("by_domain", ["domain"]),

  // Company sign-in (SAML) for a workspace: the company's sign-in page and the certificate that signs its answers.
  // One row per workspace; the domain is the confirmed company email domain of the admin who set it up.
  samlConnections: defineTable({
    organizationId: v.string(),
    domain: v.string(),
    entryPoint: v.string(),
    idpIssuer: v.string(),
    certificate: v.string(),
    enabled: v.boolean(),
    // Set once the domain's DNS holds our verification record; company sign-in cannot be turned on before that.
    domainVerified: v.optional(v.boolean()),
    updatedBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_organizationId", ["organizationId"])
    .index("by_domain", ["domain"]),

  // One-time codes that hand a checked SAML sign-in from the web server to the sign-in service. Stored hashed, used once, live 2 minutes.
  samlLoginCodes: defineTable({
    codeHash: v.string(),
    connectionId: v.id("samlConnections"),
    nameId: v.string(),
    email: v.string(),
    name: v.string(),
    // Hash of a random value the web server also left in this browser's cookie, so the code only works in the browser that signed in.
    browserHash: v.optional(v.string()),
    expiresAt: v.number(),
  }).index("by_codeHash", ["codeHash"]),

  // A signed-in person asking to link their existing account to company sign-in. The token is in an httpOnly cookie
  // in their browser; only its hash is here. Used once, lives 10 minutes.
  samlLinkIntents: defineTable({
    tokenHash: v.string(),
    userId: v.string(),
    organizationId: v.string(),
    expiresAt: v.number(),
  }).index("by_tokenHash", ["tokenHash"]),

  // Shared memory for the SAML library across web servers: request IDs it sent and assertion IDs it has seen.
  samlCache: defineTable({
    key: v.string(),
    value: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
  }).index("by_key", ["key"]),
});
