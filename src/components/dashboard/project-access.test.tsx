import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName, type FunctionReference } from "convex/server";

type Access = { canChange: boolean; canAdmin: boolean; canPay: boolean };
const state = vi.hoisted(() => ({ access: undefined as Access | null | undefined, usage: undefined as { spans: number; planTier: string; projects: number; trialAvailable: boolean } | undefined }));
const answers: Record<string, unknown> = {
  "projects:getProjectManagementSummary": { project: { planTier: "free" }, totals: { totalCostUsd: 0, totalRuns: 0, totalSpans: 0, failedRuns: 0 } },
  "projects:getProjectById": { name: "Bot", planTier: "free" },
  "billing:getMyBillingAccount": { stripeCustomerId: "cus_1", stripeSubscriptionId: null },
  "aiChecks:summary": { planTier: "pro", monthlyLimit: 100, dailyLimit: null, usedThisMonth: 1, usedToday: 1, topupChecksLeft: 0, level: 0, alerts: true, freePaused: false, days: [], topups: [] },
  "budgets:overview": { now: 0, truncated: false, budgets: [{ _id: "b", name: "Monthly", period: "month", limitUsd: 5, warnAtPercent: 80, enabled: true, emailTo: [], spent: 1, unknownSteps: 0, level: "ok", projected: null, periodEnd: 1 }] },
  "weeklySummary:get": { enabled: true, emailTo: ["a•••@acme.com"], hasSlack: true, lastSentWeek: null, sendDay: 0, sendHour: 8, emailConfigured: true, truncated: false, preview: { title: "Week", lines: [], topRuns: [], totals: { runs: 1 } }, scanLimit: 1 },
  "automations:list": [{ _id: "r", name: "Page me", eventSource: "run.failed", actionType: "webhook", destination: "x", active: true }],
  "guardHalts:forProject": { paid: true, maxCostUsd: 2, halts: [{ scope: "run", target: "r1", reason: "cost", createdAt: 0 }] },
  "llmConnections:list": [{ _id: "c", label: "Main", provider: "openai", baseUrl: "https://x", keyLast4: "abcd", isDefault: false }],
  "modelDefinitions:get": { prices: [{ pattern: "gpt-x", inputPerM: 1, outputPerM: 2 }], seen: [{ model: "other", runs: 1, costUsd: 0 }], scannedRuns: 1 },
  "scoreConfigs:list": { configs: [{ _id: "s", name: "grounded", dataType: "boolean", stats: { count: 0, judged: 0, passCount: 0, average: null } }], undefinedNames: [] },
  "batchActions:preview": { matched: 1, scanned: 1, capped: false, problem: null, sample: [] },
};
vi.mock("convex/react", () => ({
  useQuery: (ref: FunctionReference<"query">) => (getFunctionName(ref) === "projects:myAccess" ? state.access : answers[getFunctionName(ref)]),
  useMutation: () => async () => null,
  useAction: () => async () => null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/p", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: { user: { email: "me@acme.com" } } }) } }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => state.usage }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: true }) }));

import { ProjectUsage } from "./account/usage-tab";
import { AiChecksBilling } from "./ai-checks-billing";
import { BudgetsPanel } from "./alerts/budgets-panel";
import { WeeklySummaryPanel } from "./alerts/weekly-summary-panel";
import { ApiKeysManager } from "./api-keys-manager";
import { AutomationsWorkspace, NewAutomationForm } from "./automations-workspace";
import { BillingPlan } from "./billing-plan";
import { FoundingCard } from "./founding-card";
import { ProjectDataControls } from "./project-data-controls";
import { SpendGuardSettings } from "./spend-guard-settings";
import { UpgradeToPro } from "./tracing/ask-ai-panel";
import { LockedRange } from "./tracing/time-range-picker";
import { UncoilBatchActions } from "./uncoil-batch-actions";
import { UncoilIntegrations } from "./uncoil-integrations";
import { UncoilLlmConnections } from "./uncoil-llm-connections";
import { UncoilModelDefinitions } from "./uncoil-model-definitions";
import { UncoilScoreConfigs } from "./uncoil-score-configs";
import { UpgradeBanner } from "./upgrade-banner";
import { UpgradePrompt } from "./upgrade-prompt";
import { UsageMeter } from "./usage-meter";

const viewer = { canChange: false, canAdmin: false, canPay: false };
const developer = { canChange: true, canAdmin: false, canPay: false };
const admin = { canChange: true, canAdmin: true, canPay: false };
const creator = { canChange: true, canAdmin: true, canPay: true };
// Some test runs define a window without an address; these pages render as they do on the server.
vi.stubGlobal("window", undefined);
const show = (page: ReactElement, access: Access | undefined) => {
  state.access = access;
  return renderToStaticMarkup(page);
};

const CHANGE = "Ask a developer or an admin in your workspace.";
const ADMIN = "Only a workspace owner or admin";
const PAY = "Only the person who created this project can change its plan.";

describe("pages leave out what the person may not do", () => {
  it.each([
    ["Cost budgets", <BudgetsPanel key="p" projectId="p" />, ["New budget", "Pause Monthly", "Delete Monthly"], viewer, developer, CHANGE],
    ["Weekly summary", <WeeklySummaryPanel key="p" projectId="p" />, ["Save changes", "Turn off", "Send me a test now", "Remove saved Slack link"], viewer, developer, CHANGE],
    ["Automations", <AutomationsWorkspace key="p" projectId="p" />, ["Turn on", "Run rule Page me", "Edit Page me", "Delete Page me"], viewer, developer, CHANGE],
    ["New automation", <NewAutomationForm key="p" projectId="p" />, ["Turn on"], viewer, developer, CHANGE],
    ["Spend guard", <SpendGuardSettings key="p" projectId="p" />, ["Stop every agent", "Turn on to stop", "Save cap", "Let it run"], viewer, developer, CHANGE],
    ["Model prices", <UncoilModelDefinitions key="p" projectId="p" />, ["Add price", "Save prices", "Remove gpt-x"], viewer, developer, CHANGE],
    ["Scores", <UncoilScoreConfigs key="p" projectId="p" />, ["Edit grounded", "Remove grounded", "Add score type"], viewer, developer, CHANGE],
    ["Batch actions", <UncoilBatchActions key="p" projectId="p" />, ["Review and run"], viewer, developer, CHANGE],
    ["API keys", <ApiKeysManager key="p" projectId="p" />, ["New key"], developer, admin, ADMIN],
    ["Model connections", <UncoilLlmConnections key="p" projectId="p" />, ["Remove Main", "Make default", "Save connection"], developer, admin, ADMIN],
    ["Integrations", <UncoilIntegrations key="p" projectId="p" />, ["Save integrations", "Send test alert"], developer, admin, ADMIN],
    ["Data", <ProjectDataControls key="p" projectId="p" projectName="Bot" />, ["Download all data", "Delete this project"], developer, admin, ADMIN],
    ["AI checks", <AiChecksBilling key="p" projectId="p" />, ["Monthly AI check level", "Top up, one-time", "Email the project owner"], developer, admin, ADMIN],
    ["Billing", <BillingPlan key="p" projectId="p" />, ["Change plan<", "Choose Pro", "Choose Team"], admin, creator, PAY],
  ] as const)("%s", (_name, page, controls, refused, allowed, note) => {
    const without = show(page, refused);
    expect(controls.filter((text) => without.includes(text))).toEqual([]);
    expect(without).toContain(note);
    const withAll = show(page, allowed);
    expect(controls.filter((text) => !withAll.includes(text))).toEqual([]);
    expect(withAll).not.toContain('role="note"');
    // Nobody is told they lack access before the answer is in.
    expect(show(page, undefined)).not.toContain('role="note"');
  });

  it("hides the billing portal from people who are not project admins", () => {
    expect(show(<BillingPlan projectId="p" />, developer)).not.toContain("Manage billing");
    expect(show(<BillingPlan projectId="p" />, admin)).toContain("Manage billing");
  });

  it.each([
    ["prompt", <UpgradePrompt key="p" feature="Alerts" projectId="p">Why</UpgradePrompt>],
    ["banner", <UpgradeBanner key="p" projectId="p" />],
    ["usage meter", <UsageMeter key="p" projectId="p" />],
    ["account usage tab", <ProjectUsage key="p" projectId="p" name="Bot" tier="free" />],
    ["Ask AI answer", <UpgradeToPro key="p" projectId="p" />],
  ] as const)("tells people who can't pay who can, instead of the checkout link in the %s", (_name, page) => {
    state.usage = { spans: 50_000, planTier: "free", projects: 1, trialAvailable: true };
    const refused = show(page, admin);
    const allowed = show(page, creator);
    const waiting = show(page, undefined);
    state.usage = undefined;
    expect(waiting).not.toMatch(/plan=pro|role="note"|Upgrade before|Upgrade to keep/);
    expect(refused).not.toContain("plan=pro");
    expect(refused).toContain(PAY);
    expect(allowed).toContain("plan=pro");
    expect(allowed).not.toContain(PAY);
  });

  it("shows the founding code only to the person who can use it", () => {
    expect(show(<FoundingCard projectId="p" />, admin)).toBe("");
    expect(show(<FoundingCard projectId="p" />, creator)).toContain("Founding members");
  });

  it("links a longer time range to checkout only for the person who can pay", () => {
    expect(renderToStaticMarkup(<LockedRange label="Last 90 days" projectId="p" canPay />)).toContain("plan=pro");
    const locked = renderToStaticMarkup(<LockedRange label="Last 90 days" projectId="p" canPay={false} />);
    expect(locked).toContain("Last 90 days");
    expect(locked).not.toContain("href");
  });

  it("does not put the viewer's own address in the weekly summary form", () => {
    expect(show(<WeeklySummaryPanel projectId="p" />, viewer)).toContain("a•••@acme.com");
    const saved = answers["weeklySummary:get"];
    answers["weeklySummary:get"] = { ...(saved as object), emailTo: [] };
    expect(show(<WeeklySummaryPanel projectId="p" />, viewer)).not.toContain('value="me@acme.com"');
    expect(show(<WeeklySummaryPanel projectId="p" />, developer)).toContain('value="me@acme.com"');
    answers["weeklySummary:get"] = saved;
  });
});
