import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName, type FunctionReference } from "convex/server";

const overview = { rules: [] as unknown[], planTier: "pro", now: 0, history: [] as unknown[], quietHours: null };
const access = { canChange: true, canAdmin: true, canPay: true };

vi.mock("@/hooks/use-refreshed-query", () => ({
  useRefreshedQuery: (fn: FunctionReference<"query">) => ({ data: getFunctionName(fn) === "alertRules:overview" ? overview : undefined, refresh: () => {} }),
}));
vi.mock("convex/react", () => ({
  useQuery: (fn: FunctionReference<"query">) => (getFunctionName(fn) === "projects:myAccess" ? access : undefined),
  useMutation: () => async () => null,
  useAction: () => async () => null,
}));
const usage = { trialAvailable: true };
vi.mock("@/hooks/use-monthly-usage", () => ({ useMonthlyUsage: (_id: string, enabled: boolean) => (enabled ? usage : undefined) }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/dashboard/p1/alerts", useSearchParams: () => new URLSearchParams() }));

const { default: AlertsPage } = await import("../../../app/(frontend)/dashboard/[projectId]/alerts/page");

async function renderAlerts(searchParams: Record<string, string>) {
  const page = await AlertsPage({ params: Promise.resolve({ projectId: "p1" }), searchParams: Promise.resolve(searchParams) });
  return renderToStaticMarkup(page);
}

describe("alerts page", () => {
  it("opens the new rule form for view=create", async () => {
    overview.planTier = "pro";
    expect(await renderAlerts({ view: "create" })).toContain('aria-label="New alert rule"');
    expect(await renderAlerts({})).not.toContain('aria-label="New alert rule"');
  });

  it("shows a viewer the rules without the buttons the server would refuse, and says who can change them", async () => {
    const buttons = /New rule|Create your first rule|Set quiet hours|Pause Old|Delete Old|Snooze Old|Send a test|Add a tag|Remove tag|New alert rule/g;
    const rule = { _id: "a", name: "Old", metric: "failed_runs", threshold: 5, windowMinutes: 60, emailTo: [], hasSlack: true, tags: ["api"], value: 1, series: [1, 2], enabled: true, state: "ok" };
    overview.planTier = "pro";
    overview.rules = [rule];
    const editor = await renderAlerts({ view: "create" });
    access.canChange = false;
    const viewer = await renderAlerts({ view: "create" });
    overview.rules = [];
    const emptyForViewer = await renderAlerts({ view: "create" });
    access.canChange = true;
    expect(new Set(editor.match(buttons)).size).toBe(9);
    expect(editor).not.toContain("Your role can look");
    expect(viewer).toContain("Old");
    for (const html of [viewer, emptyForViewer]) {
      expect(html.match(buttons)).toBeNull();
      expect(html).toContain("Ask a developer or an admin in your workspace.");
    }
  });

  it("asks about error text with a ticked box on a new rule, and shows what a saved rule does", async () => {
    overview.planTier = "pro";
    expect(await renderAlerts({ view: "create" })).toMatch(/<input type="checkbox"[^>]*checked=""[^>]*\/><span><span class="block">Include the error text/);
    const base = { metric: "failed_runs", threshold: 5, windowMinutes: 60, emailTo: [], hasSlack: false, value: 1, series: [1, 2], enabled: true, state: "ok" };
    overview.rules = [{ ...base, _id: "a", name: "Old" }, { ...base, _id: "b", name: "New", includeError: true }, { ...base, _id: "c", name: "Spend", metric: "cost_usd" }];
    const html = await renderAlerts({});
    overview.rules = [];
    expect(html).toMatch(/aria-label="Include error text in messages from New"[^>]*checked=""/);
    expect(html).toContain('messages from Old"');
    expect(html).not.toMatch(/messages from Old"[^>]*checked/);
    expect(html).not.toContain("messages from Spend");
  });

  it("shows the upgrade prompt instead of the form on the Free plan", async () => {
    overview.planTier = "free";
    const html = await renderAlerts({ view: "create" });
    expect(html).not.toContain('aria-label="New alert rule"');
    expect(html).toContain("Get told by email or Slack");
    expect(html).toContain("7 days free, once per account");
    usage.trialAvailable = false;
    expect(await renderAlerts({ view: "create" })).not.toContain("7 days free");
  });
});

describe("alert rule filters", () => {
  const rules = [
    { name: "Error rate", status: "firing" as const, tags: ["api"], environment: "prod" },
    { name: "Daily spend", status: "ok" as const, tags: [], environment: null },
  ];

  it("lists every rule again after a search with no matches is cleared", async () => {
    const { filterRules, NO_FILTERS, NoRulesMatch } = await import("./alerts-workspace");
    const searched = { ...NO_FILTERS, query: "zzz" };
    expect(filterRules(rules, searched)).toEqual([]);
    expect(renderToStaticMarkup(NoRulesMatch({ onClear: () => {} }))).toContain("Clear filters");
    expect(filterRules(rules, NO_FILTERS)).toHaveLength(2);
  });
});

describe("alert status summary", () => {
  it("counts firing, ok and paused rules in the banner", async () => {
    const base = { metric: "failed_runs", threshold: 5, windowMinutes: 60, emailTo: [], hasSlack: false, value: 1, series: [1, 2] };
    overview.rules = [
      { ...base, _id: "a", name: "A", enabled: true, state: "firing" },
      { ...base, _id: "b", name: "B", enabled: true, state: "ok" },
      { ...base, _id: "c", name: "C", enabled: false, state: "ok" },
    ];
    const html = await renderAlerts({});
    overview.rules = [];
    expect(html).toContain("rule needs you");
    expect(html).toMatch(/1 firing.*1 ok.*1 paused/);
  });
});
