/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as adminTwoStep from "../adminTwoStep.js";
import type * as agentGrades from "../agentGrades.js";
import type * as agentRuns from "../agentRuns.js";
import type * as aiChecks from "../aiChecks.js";
import type * as alertMessages from "../alertMessages.js";
import type * as alertMetrics from "../alertMetrics.js";
import type * as alertRules from "../alertRules.js";
import type * as alertStats from "../alertStats.js";
import type * as alerts from "../alerts.js";
import type * as autoScoring from "../autoScoring.js";
import type * as analyticsCache from "../analyticsCache.js";
import type * as annotations from "../annotations.js";
import type * as apiKeyAccess from "../apiKeyAccess.js";
import type * as auditLogs from "../auditLogs.js";
import type * as auth from "../auth.js";
import type * as automationRuntime from "../automationRuntime.js";
import type * as automations from "../automations.js";
import type * as backupWatch from "../backupWatch.js";
import type * as billing from "../billing.js";
import type * as budgets from "../budgets.js";
import type * as chatAlerts from "../chatAlerts.js";
import type * as comments from "../comments.js";
import type * as costCounters from "../costCounters.js";
import type * as crons from "../crons.js";
import type * as dashboardWidgetConfig from "../dashboardWidgetConfig.js";
import type * as dashboards from "../dashboards.js";
import type * as databaseNotices from "../databaseNotices.js";
import type * as datasets from "../datasets.js";
import type * as deviceLogins from "../deviceLogins.js";
import type * as discordAlert from "../discordAlert.js";
import type * as discordAlerts from "../discordAlerts.js";
import type * as domainJoin from "../domainJoin.js";
import type * as errorGroups from "../errorGroups.js";
import type * as evaluation from "../evaluation.js";
import type * as emailUnsubscribe from "../emailUnsubscribe.js";
import type * as endedMemberships from "../endedMemberships.js";
import type * as evaluationEngine from "../evaluationEngine.js";
import type * as evaluators from "../evaluators.js";
import type * as freeAiBudget from "../freeAiBudget.js";
import type * as experiments from "../experiments.js";
import type * as failureEmail from "../failureEmail.js";
import type * as fixes from "../fixes.js";
import type * as functions from "../functions.js";
import type * as guardHalts from "../guardHalts.js";
import type * as healthReports from "../healthReports.js";
import type * as http from "../http.js";
import type * as keptRuns from "../keptRuns.js";
import type * as keyAddedEmail from "../keyAddedEmail.js";
import type * as keyPausedEmail from "../keyPausedEmail.js";
import type * as lastWorkspace from "../lastWorkspace.js";
import type * as latePayment from "../latePayment.js";
import type * as leads from "../leads.js";
import type * as notificationPreferences from "../notificationPreferences.js";
import type * as ownerMigration from "../ownerMigration.js";
import type * as projectActivity from "../projectActivity.js";
import type * as projectApiKeys from "../projectApiKeys.js";
import type * as projectData from "../projectData.js";
import type * as notify from "../notify.js";
import type * as onboardingAnswers from "../onboardingAnswers.js";
import type * as passwordHashing from "../passwordHashing.js";
import type * as projectMoves from "../projectMoves.js";
import type * as projects from "../projects.js";
import type * as prompts from "../prompts.js";
import type * as quietHours from "../quietHours.js";
import type * as resilience from "../resilience.js";
import type * as retention from "../retention.js";
import type * as sandbox from "../sandbox.js";
import type * as samlSso from "../samlSso.js";
import type * as savedViews from "../savedViews.js";
import type * as siteWatch from "../siteWatch.js";
import type * as topics from "../topics.js";
import type * as sharedTraces from "../sharedTraces.js";
import type * as sessions from "../sessions.js";
import type * as batchActions from "../batchActions.js";
import type * as batchRules from "../batchRules.js";
import type * as linkedRecords from "../linkedRecords.js";
import type * as llmConnections from "../llmConnections.js";
import type * as memberAudit from "../memberAudit.js";
import type * as modelDefinitions from "../modelDefinitions.js";
import type * as monthlySpans from "../monthlySpans.js";
import type * as modelPricing from "../modelPricing.js";
import type * as scoreConfigRules from "../scoreConfigRules.js";
import type * as scoreConfigs from "../scoreConfigs.js";
import type * as settingsAccess from "../settingsAccess.js";
import type * as serverAuth from "../serverAuth.js";
import type * as setupHealth from "../setupHealth.js";
import type * as setupNudge from "../setupNudge.js";
import type * as spendMetrics from "../spendMetrics.js";
import type * as usageNotices from "../usageNotices.js";
import type * as userFeedback from "../userFeedback.js";
import type * as weeklySummary from "../weeklySummary.js";
import type * as workspacePlans from "../workspacePlans.js";
import type * as welcomeEmail from "../welcomeEmail.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  adminTwoStep: typeof adminTwoStep;
  agentGrades: typeof agentGrades;
  agentRuns: typeof agentRuns;
  aiChecks: typeof aiChecks;
  alertMessages: typeof alertMessages;
  alertMetrics: typeof alertMetrics;
  alertRules: typeof alertRules;
  alertStats: typeof alertStats;
  alerts: typeof alerts;
  autoScoring: typeof autoScoring;
  analyticsCache: typeof analyticsCache;
  annotations: typeof annotations;
  apiKeyAccess: typeof apiKeyAccess;
  auditLogs: typeof auditLogs;
  auth: typeof auth;
  automationRuntime: typeof automationRuntime;
  automations: typeof automations;
  backupWatch: typeof backupWatch;
  billing: typeof billing;
  budgets: typeof budgets;
  chatAlerts: typeof chatAlerts;
  comments: typeof comments;
  costCounters: typeof costCounters;
  crons: typeof crons;
  dashboardWidgetConfig: typeof dashboardWidgetConfig;
  dashboards: typeof dashboards;
  databaseNotices: typeof databaseNotices;
  datasets: typeof datasets;
  deviceLogins: typeof deviceLogins;
  discordAlert: typeof discordAlert;
  discordAlerts: typeof discordAlerts;
  domainJoin: typeof domainJoin;
  errorGroups: typeof errorGroups;
  evaluation: typeof evaluation;
  emailUnsubscribe: typeof emailUnsubscribe;
  endedMemberships: typeof endedMemberships;
  evaluationEngine: typeof evaluationEngine;
  evaluators: typeof evaluators;
  freeAiBudget: typeof freeAiBudget;
  experiments: typeof experiments;
  failureEmail: typeof failureEmail;
  fixes: typeof fixes;
  functions: typeof functions;
  guardHalts: typeof guardHalts;
  healthReports: typeof healthReports;
  http: typeof http;
  keptRuns: typeof keptRuns;
  keyAddedEmail: typeof keyAddedEmail;
  keyPausedEmail: typeof keyPausedEmail;
  lastWorkspace: typeof lastWorkspace;
  latePayment: typeof latePayment;
  leads: typeof leads;
  notificationPreferences: typeof notificationPreferences;
  ownerMigration: typeof ownerMigration;
  projectActivity: typeof projectActivity;
  projectApiKeys: typeof projectApiKeys;
  projectData: typeof projectData;
  notify: typeof notify;
  onboardingAnswers: typeof onboardingAnswers;
  passwordHashing: typeof passwordHashing;
  projectMoves: typeof projectMoves;
  projects: typeof projects;
  prompts: typeof prompts;
  quietHours: typeof quietHours;
  resilience: typeof resilience;
  retention: typeof retention;
  samlSso: typeof samlSso;
  sandbox: typeof sandbox;
  savedViews: typeof savedViews;
  siteWatch: typeof siteWatch;
  topics: typeof topics;
  sharedTraces: typeof sharedTraces;
  sessions: typeof sessions;
  batchActions: typeof batchActions;
  batchRules: typeof batchRules;
  linkedRecords: typeof linkedRecords;
  llmConnections: typeof llmConnections;
  memberAudit: typeof memberAudit;
  modelDefinitions: typeof modelDefinitions;
  monthlySpans: typeof monthlySpans;
  modelPricing: typeof modelPricing;
  scoreConfigRules: typeof scoreConfigRules;
  scoreConfigs: typeof scoreConfigs;
  serverAuth: typeof serverAuth;
  settingsAccess: typeof settingsAccess;
  setupHealth: typeof setupHealth;
  setupNudge: typeof setupNudge;
  spendMetrics: typeof spendMetrics;
  usageNotices: typeof usageNotices;
  userFeedback: typeof userFeedback;
  weeklySummary: typeof weeklySummary;
  workspacePlans: typeof workspacePlans;
  welcomeEmail: typeof welcomeEmail;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
};
