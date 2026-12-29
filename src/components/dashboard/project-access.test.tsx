// @vitest-environment node
// Pictures use next/image, which needs plain Node server rendering here.
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName, type FunctionReference } from "convex/server";

type Access = { canChange: boolean; canAdmin: boolean; canPay: boolean };
const state = vi.hoisted(() => ({ access: undefined as Access | null | undefined, usage: undefined as { spans: number; planTier: string; projects: number; trialAvailable: boolean } | undefined }));
const answers: Record<string, unknown> = {
  "projects:getProjectManagementSummary": { project: { planTier: "free" }, totals: { totalCostUsd: 0, totalRuns: 0, totalSpans: 0, failedRuns: 0 } },
  "projects:getProjectById": { name: "Bot", planTier: "free" },
  "billing:getMyPlan": { hasCustomer: true, hasSubscription: false },
  "aiChecks:hostedAi": { on: false, canChange: true, ownCompany: "Mistral" },
  "aiChecks:summary": { planTier: "pro", monthlyLimit: 100, dailyLimit: null, usedThisMonth: 1, usedToday: 1, topupChecksLeft: 0, level: 0, alerts: true, freePaused: false, days: [], topups: [] },
  "budgets:overview": { now: 0, truncated: false, budgets: [{ _id: "b", name: "Monthly", period: "month", limitUsd: 5, warnAtPercent: 80, enabled: true, emailTo: [], spent: 1, unknownSteps: 0, level: "ok", projected: null, periodEnd: 1 }] },
  "weeklySummary:get": { enabled: true, emailTo: ["a•••@acme.com"], hasSlack: true, lastSentWeek: null, sendDay: 0, sendHour: 8, emailConfigured: true, truncated: false, preview: { title: "Week", lines: [], topRuns: [], totals: { runs: 1 } }, scanLimit: 1 },
  "automations:list": [{ _id: "r", name: "Page me", eventSource: "run.failed", actionType: "webhook", destination: "x", active: true }],
  "guardHalts:forProject": { paid: true, maxCostUsd: 2, halts: [{ scope: "run", target: "r1", reason: "cost", createdAt: 0 }] },
  "llmConnections:list": [{ _id: "c", label: "Main", provider: "openai", baseUrl: "https://x", keyLast4: "abcd", isDefault: false }],
  "modelDefinitions:get": { prices: [{ pattern: "gpt-x", inputPerM: 1, outputPerM: 2 }], seen: [{ model: "other", runs: 1, costUsd: 0 }], scannedRuns: 1 },
  "scoreConfigs:list": { configs: [{ _id: "s", name: "grounded", dataType: "boolean", stats: { count: 0, judged: 0, passCount: 0, average: null } }], undefinedNames: [] },
  "dashboards:list": [{ _id: "d", name: "Overview", isDefault: true, updatedAt: 0, widgets: [] }],
  "prompts:list": [{ _id: "pr", name: "support", description: "", updatedAt: 0, versions: [{ _id: "v1", version: 1, labels: ["production"], content: "Hi", variables: [], createdAt: 0 }] }],
  "evaluators:overview": [{ evaluator: { _id: "e", name: "polite", type: "llm_judge", criteria: "not_empty", active: true, createdAt: 0 }, config: null, stats: { runs: 0, passed: 0, failed: 0, errored: 0, passRate: null, lastRunAt: null, windowFull: false } }],
  "evaluators:agreementSetup": { runs: [{ traceId: "r", good: true }] },
  "experiments:list": ["x2", "x1"].map((id) => ({ _id: id, name: id, datasetId: "ds", promptVersionId: "v1", status: "draft", results: [], resultCount: 0, createdAt: 0 })),
  "datasets:overview": [{ dataset: { _id: "ds", name: "questions", version: 1 }, itemCount: 1, countCapped: false, withExpected: 0, fromTraces: 0, experimentCount: 0 }],
  "datasets:items": { rows: [{ _id: "i", input: "What is it?" }], more: false },
  "evaluation:listDatasets": [{ _id: "ds", name: "questions", createdBy: "me", items: [] }],
  "evaluationEngine:overview": { recentJobs: [] },
  "evaluationEngine:listMonitors": [{ _id: "m", name: "policy", active: true, aggregation: "count", threshold: 1, windowMinutes: 15, minSamples: 1 }],
  "batchActions:preview": { matched: 1, scanned: 1, capped: false, problem: null, sample: [] },
};
vi.mock("convex/react", () => ({
  useQuery: (ref: FunctionReference<"query">, args?: object | "skip") => {
    if (getFunctionName(ref) !== "projects:myAccess") return answers[getFunctionName(ref)];
    // The server refuses the demo's id, and a refused query breaks the page.
    if (typeof args === "object" && "projectId" in args && args.projectId === "demo") throw new Error("not a project id");
    return args === "skip" ? undefined : state.access;
  },
  useMutation: () => async () => null,
  useAction: () => async () => null,
}));
vi.mock("@/hooks/use-refreshed-query", () => ({ useRefreshedQuery: (ref: FunctionReference<"query">) => ({ data: answers[getFunctionName(ref)], refresh: () => {} }) }));
vi.mock("@/hooks/use-day-usage", () => ({ useDayUsage: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/p", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: { user: { id: "me", email: "me@acme.com" } } }) } }));
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: () => state.usage }));
vi.mock("@/hooks/use-convex-auth-readiness", () => ({ useConvexAuthReadiness: () => ({ isAuthenticated: true }) }));

import { AddToTestSetButton } from "./add-to-test-set-button";
import { AiChecksBilling } from "./ai-checks-billing";
import { BudgetsPanel } from "./alerts/budgets-panel";
import { WeeklySummaryPanel } from "./alerts/weekly-summary-panel";
import { ApiKeysManager } from "./api-keys-manager";
import { AutomationsWorkspace, NewAutomationForm } from "./automations-workspace";
import { BillingPlan } from "./billing-plan";
import { DatasetsWorkspace } from "./datasets/datasets-workspace";
import { EvaluationEngineDashboard } from "./evaluation-engine-dashboard";
import { EvaluatorsWorkspace, PastRuns } from "./evaluators/evaluators-workspace";
import { ExperimentsWorkspace } from "./experiments/experiments-workspace";
import { FoundingCard } from "./founding-card";
import { useProjectAccess } from "./project-access";
import { DeleteProject, ProjectDataControls } from "./project-data-controls";
import { PromptManagement } from "./prompt-management";
import { PlaygroundWorkspace } from "./prompts/playground-workspace";
import { PromptsWorkspace } from "./prompts/prompts-workspace";
import { SpendGuardSettings } from "./spend-guard-settings";
import { UpgradeToPro } from "./tracing/ask-ai-panel";
import { BatchBar } from "./tracing/batch-bar";
import { ShareChoice } from "./tracing/saved-views";
import { LockedRange } from "./tracing/time-range-picker";
import { UncoilBatchActions } from "./uncoil-batch-actions";
import { UncoilIntegrations } from "./uncoil-integrations";
import { UncoilLlmConnections } from "./uncoil-llm-connections";
import { UncoilModelDefinitions } from "./uncoil-model-definitions";
import { UncoilScoreConfigs } from "./uncoil-score-configs";
import { UpgradeBanner } from "./upgrade-banner";
import { UpgradePrompt } from "./upgrade-prompt";
import { UsageMeter } from "./usage-meter";
import { useDemoBoards } from "./widgets/board-store";
import { DashboardsBoard } from "./widgets/dashboards-board";
import { DashboardsWorkspace } from "./widgets/dashboards-workspace";
import { WidgetLibrary } from "./widgets/widget-library";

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
const PAY = "Only the person who created this project can change its plan";

describe("pages leave out what the person may not do", () => {
  it.each([
    ["Cost budgets", <BudgetsPanel key="p" projectId="p" />, ["New budget", "Pause Monthly", "Delete Monthly"], viewer, developer, CHANGE],
    ["Weekly summary", <WeeklySummaryPanel key="p" projectId="p" />, ["Save changes", "Turn off", "Send me a test now", "Remove saved Slack link"], viewer, developer, CHANGE],
    ["Automations", <AutomationsWorkspace key="p" projectId="p" />, ["Turn on", "Run rule Page me", "Edit Page me", "Delete Page me"], viewer, developer, CHANGE],
    ["New automation", <NewAutomationForm key="p" projectId="p" />, ["Turn on"], viewer, developer, CHANGE],
    ["Spend guard", <SpendGuardSettings key="p" projectId="p" />, ["Stop every agent", "Turn it on to stop", "Save cap", "Let it run"], viewer, developer, CHANGE],
    ["Model prices", <UncoilModelDefinitions key="p" projectId="p" />, ["Add price", "Save prices", "Remove gpt-x"], viewer, developer, CHANGE],
    ["Scores", <UncoilScoreConfigs key="p" projectId="p" />, ["Edit grounded", "Remove grounded", "Add score type"], viewer, developer, CHANGE],
    ["Batch actions", <UncoilBatchActions key="p" projectId="p" />, ["Review and run"], viewer, developer, CHANGE],
    ["Dashboards", <DashboardsWorkspace key="p" projectId="p" />, ["New board", "Edit board", "Add a widget"], viewer, developer, CHANGE],
    ["Widget library", <WidgetLibrary key="p" projectId="p" />, ["Add to Overview"], viewer, developer, CHANGE],
    ["Prompts", <PromptsWorkspace key="p" projectId="p" initialQuery={{ prompt: "pr" }} />, ["New prompt", "New version", "Edit details", "Roll back", "Point at v1", "Edit as new version"], viewer, developer, CHANGE],
    ["New prompt", <PromptManagement key="p" projectId="p" />, ["Create prompt", "Save version", "Save details", ">staging<"], viewer, developer, CHANGE],
    ["Evaluators", <EvaluatorsWorkspace key="p" projectId="p" initialQuery={{ id: "e" }} />, ["New evaluator", "Switch off", ">Edit<", "Compare with my labels"], viewer, developer, CHANGE],
    ["Experiments", <ExperimentsWorkspace key="p" projectId="p" initialQuery={{}} />, ["New experiment", "Run it now"], viewer, developer, CHANGE],
    ["Datasets", <DatasetsWorkspace key="p" projectId="p" />, ["New dataset", "Paste rows", "Run an experiment", "New input", "Edit input of row 1", "Delete row 1"], viewer, developer, CHANGE],
    ["Evaluation overview", <EvaluationEngineDashboard key="p" projectId="p" />, ["Save evaluator", "Create suite", "Queue run", "Enable monitor"], viewer, developer, CHANGE],
    ["Evaluation datasets", <EvaluationEngineDashboard key="p" projectId="p" section="datasets" />, ["Create dataset", "Add item", "Import JSON items"], viewer, developer, CHANGE],
    ["Evaluation monitors", <EvaluationEngineDashboard key="p" projectId="p" section="monitors" />, ["Enable monitor", ">Disable<"], viewer, developer, CHANGE],
    ["Playground", <PlaygroundWorkspace key="p" projectId="p" />, [">Run<"], viewer, developer, CHANGE],
    ["Selected runs", <BatchBar key="p" projectId="p" runIds={["r"]} onClear={() => {}} />, ["Add to test set", "Run a check", "All matching runs"], viewer, developer, CHANGE],
    ["API keys", <ApiKeysManager key="p" projectId="p" />, ["New key"], developer, admin, ADMIN],
    ["Model connections", <UncoilLlmConnections key="p" projectId="p" />, ["Remove Main", "Make default", "Save connection"], developer, admin, ADMIN],
    ["Integrations", <UncoilIntegrations key="p" projectId="p" />, ["Save integrations", "Send test alert"], developer, admin, ADMIN],
    ["Data", <ProjectDataControls key="p" projectId="p" />, ["Download all data"], developer, admin, ADMIN],
    ["Delete project", <DeleteProject key="p" projectId="p" projectName="Bot" />, ["Delete this project…"], developer, admin, ADMIN],
    ["AI checks", <AiChecksBilling key="p" projectId="p" />, ["Email the project owner"], developer, admin, ADMIN],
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

  it("offers AI checks only while an AI can grade", () => {
    const pages = [<EvaluatorsWorkspace key="e" projectId="p" initialQuery={{ id: "e" }} />, <ExperimentsWorkspace key="x" projectId="p" initialQuery={{}} />];
    const offered = () => pages.map((page) => show(page, developer)).join("").match(/Run it now|Run on past runs/g) ?? [];
    expect(offered()).toEqual(["Run on past runs", "Run it now"]);
    const own = answers["aiChecks:hostedAi"];
    answers["aiChecks:hostedAi"] = { on: true, canChange: true, ownCompany: null };
    try { expect(offered()).toEqual([]); } finally { answers["aiChecks:hostedAi"] = own; }
  });

  it("hides the billing portal from people who are not project admins", () => {
    expect(show(<BillingPlan projectId="p" />, developer)).not.toContain("Card and invoices");
    expect(show(<BillingPlan projectId="p" />, admin)).toContain("Card and invoices");
  });

  it.each([
    ["prompt", <UpgradePrompt key="p" feature="Alerts" projectId="p">Why</UpgradePrompt>],
    ["banner", <UpgradeBanner key="p" projectId="p" />],
    ["usage meter", <UsageMeter key="p" projectId="p" />],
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

  it("lets everyone count past runs but offers grading only to people who can change the project", () => {
    const plan = { matching: 5, alreadyGraded: 2, toGrade: 3, limitedBy: null, estimatedCostUsd: 0, ownKey: false, aiChecks: 0 } as never;
    const refused = renderToStaticMarkup(<PastRuns projectId="p" evaluatorId="e" canChange={false} initialPlan={plan} />);
    expect(refused).toContain("Count runs");
    expect(refused).toContain("3 not graded yet.");
    expect(refused).not.toContain("Grade 3 runs");
    expect(renderToStaticMarkup(<PastRuns projectId="p" evaluatorId="e" canChange initialPlan={plan} />)).toContain("Grade 3 runs");
  });

  it("offers adding runs to a test set only to people who can change the project", () => {
    const page = <AddToTestSetButton projectId="p" runId="r" input="hi" className="" />;
    expect(show(page, viewer)).not.toContain("Add to test set");
    expect(show(page, developer)).toContain("Add to test set");
  });

  it("lets only people who can change the project share a saved view", () => {
    const choice = (canShare: boolean) => renderToStaticMarkup(<ShareChoice canShare={canShare} share={false} onShare={() => {}} stopsSharing />);
    expect(choice(true)).toContain("Share with project members");
    expect(choice(false)).not.toContain("checkbox");
    expect(choice(false)).toContain("Updating the current one stops sharing it.");
  });

  it("keeps every control in the public demo", () => {
    const Asks = () => <p>{String(useProjectAccess("demo").known)}</p>;
    expect(show(<Asks />, creator)).toBe("<p>false</p>");
    expect(show(<PlaygroundWorkspace projectId="demo" demo />, undefined)).toContain(">Run<");
    const Demo = () => <DashboardsBoard projectId="demo" store={useDemoBoards()} demo basePath="/demo" />;
    const page = show(<Demo />, undefined);
    expect(page).toContain("New board");
    expect(page).toContain("Edit board");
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
