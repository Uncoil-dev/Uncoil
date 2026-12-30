// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PanelActions, TracingExplorer, errorRateFilter, patchFilters, facetsFor, facetsIdentityKey, facetsRequestParams, listViewKey, traceRequestParams } from "./tracing-explorer";
import { listQuery } from "./format";
import { PathsPanel, pathsRequest } from "./paths-panel";
import { VersionsPanel, versionsRequest } from "./versions-panel";
import { dashboardCache } from "@/lib/client-cache";
import { AuthIdentityContext } from "@/components/auth/auth-identity-context";

// Only the Convex hooks and the app router are replaced; the toolbar itself renders for real.
vi.mock("convex/react", () => ({ useMutation: () => async () => undefined, useQuery: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => undefined }) }));

describe("TracingExplorer toolbar", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("links to the Steps page with the active filters", () => {
    vi.stubGlobal("window", { location: { search: "?status=error&trace=t1&view=tree", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    const link = [...html.matchAll(/<a [^>]*>[^<]*<\/a>/g)].map((m) => m[0]).find((a) => a.includes("/steps?"));
    expect(link).toBeDefined();
    expect(link).toMatch(/>Steps<\/a>$/);
    expect(link).toContain('aria-label="Steps, opens with the current filters"');
    const href = link!.match(/href="([^"]*)"/)![1].replaceAll("&amp;", "&");
    expect(href.startsWith("/dashboard/p1/steps?")).toBe(true);
    const params = new URLSearchParams(href.split("?")[1]);
    expect(params.get("status")).toBe("error");
    expect(params.get("range")).toBe("90d");
    expect(params.has("trace")).toBe(false);
  });

  it("offers Reset sorting only while the list is not newest first", () => {
    const draw = (search: string) => {
      vi.stubGlobal("window", { location: { search, pathname: "/dashboard/p1/tracing" } });
      return renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    };
    expect(draw("?sort=cost&dir=asc")).toContain(">Reset sorting<");
    expect(draw("")).not.toContain("Reset sorting");
    expect(draw("?sort=startedAt&dir=desc")).not.toContain("Reset sorting");
  });

  it("keeps paging controls at least 44px on phones", () => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    for (const label of ["Previous page", "Next page"]) {
      const button = html.match(new RegExp(`<button [^>]*aria-label="${label}"[^>]*>`))![0];
      expect(button).toContain("max-sm:h-11");
      expect(button).toContain("max-sm:w-11");
    }
  });

  it("keeps the phone header controls and the toolbar row at 40px on the real elements", () => {
    vi.stubGlobal("window", { location: { search: "?status=error", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    const real = [
      html.match(/<select [^>]*aria-label="Environment"[^>]*>/)![0],
      html.match(/<button [^>]*title="(New traces appear automatically|Paused\.|Live updates are off)[^>]*>/)![0],
      html.match(/<button [^>]*>Refresh<\/button>/)![0],
      html.match(/<button [^>]*aria-label="(Show|Hide) filters[^"]*"[^>]*>/)![0],
      html.match(/<button [^>]*aria-label="More[^"]*"[^>]*>/)![0],
    ];
    for (const element of real) expect(element).toMatch(/max-sm:h-10|(^|\s)h-10(\s|")/);
    const toolbar = html.match(/<div data-testid="trace-toolbar" class="([^"]*)"/)![1];
    expect(toolbar).not.toContain("overflow-x-auto");
  });

  it("moves Steps, exports, saved views and columns into a More menu on phones, without the quick filters", () => {
    vi.stubGlobal("window", { location: { search: "?status=error", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    const more = html.match(/<button [^>]*aria-label="More"[^>]*>/)![0];
    expect(more).toContain('aria-haspopup="true"');
    expect(more).toContain('aria-expanded="false"');
    const sheet = html.slice(html.indexOf('aria-label="More actions"'));
    for (const text of ["Steps", "Jump to traces", "Export CSV", "Export JSON", "Saved views", "Columns"]) expect(sheet).toContain(text);
    for (const text of [">Failed<", ">Slow<", ">Costly<"]) expect(sheet).not.toContain(text);
  });

  it("shows Failed, Slow and Costly as 40px toggles right under the header controls on phones, with a summary when one is on", () => {
    vi.stubGlobal("window", { location: { search: "?failedOnly=1", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    const controls = html.indexOf('data-testid="trace-header-controls"');
    const phoneGroup = html.match(/<div role="group" aria-label="Quick filters" class="[^"]*sm:hidden[^"]*"[^>]*>/)!;
    expect(phoneGroup[0]).not.toContain("max-sm:hidden");
    expect(html.indexOf(phoneGroup[0])).toBeGreaterThan(controls);
    expect(html.indexOf(phoneGroup[0])).toBeLessThan(html.indexOf('data-testid="trace-toolbar"'));
    const phone = html.slice(html.indexOf(phoneGroup[0]), html.indexOf("</div>", html.indexOf(phoneGroup[0])));
    for (const label of ["Failed", "Slow", "Costly"]) expect(phone).toMatch(new RegExp(`<button [^>]*aria-pressed="(true|false)"[^>]*h-10[^>]*>${label}</button>`));
    expect(phone).toMatch(/<button [^>]*aria-pressed="true"[^>]*>Failed<\/button>/);
    expect(html).toContain("Showing failed traces");
  });

  it("does not call the errors filter Failed, because it also lists recovered and running runs", () => {
    vi.stubGlobal("window", { location: { search: "?status=error", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    expect(html).not.toContain("Showing failed traces");
    expect(html).toContain('aria-label="Remove filter Errors only"');
  });

  it("opens the failed runs from the error rate, or the runs with errors when all of them recovered", () => {
    expect(errorRateFilter({ errors: 2 })).toEqual({ failedOnly: "1", status: "" });
    expect(errorRateFilter({ errors: 0 })).toEqual({ failedOnly: "", status: "error" });
  });

  it("ends Failed when a status is picked, and marks no status while Failed is on", () => {
    expect(patchFilters({ failedOnly: "1", modelId: "m" }, { status: "healthy" })).toEqual({ status: "healthy", modelId: "m" });
    expect(patchFilters({ failedOnly: "1" }, { modelId: "m" })).toEqual({ failedOnly: "1", modelId: "m" });
    expect(patchFilters({ status: "healthy" }, { failedOnly: "1", status: "" })).toEqual({ failedOnly: "1" });
    const pressed = (search: string) => {
      vi.stubGlobal("window", { location: { search, pathname: "/dashboard/p1/tracing" }, innerWidth: 1200 });
      const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
      const group = html.slice(html.indexOf('aria-label="Status"'));
      return [...group.slice(0, group.indexOf("</div>")).matchAll(/aria-pressed="(true|false)"/g)].map((match) => match[1]);
    };
    expect(pressed("?failedOnly=1")).toEqual(["false", "false", "false"]);
    expect(pressed("")).toEqual(["true", "false", "false"]);
  });

  it("shows no quick filter summary when none is active", () => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    expect(html).not.toContain("Showing ");
  });

  it("offers a phone-only jump to the rows and keeps the pager clear of the assistant button", () => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    const jump = html.match(/<button [^>]*>Jump to traces<\/button>/)![0];
    expect(jump).toContain("sm:hidden");
    expect(html).toContain('id="trace-rows"');
    expect(html.match(/<footer [^>]*>/)![0]).toContain("max-sm:pr-20");
  });
});

describe("Totals row", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["p1", "demo"])("keeps each total under its own column in project %s", (projectId) => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId, initialQuery: {} }));
    const [head, totals] = html.match(/<thead[^>]*>(.*?)<\/thead>/)![1].split('data-testid="trace-totals"');
    const status = head.match(/<th .*?<\/th>/g)!.findIndex((cell) => cell.includes("Status"));
    expect(totals.match(/<td .*?<\/td>/g)![status]).toContain("0 errors");
  });
});

describe("open panel actions", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders Collapse all panels and Jump to traces side by side as 40px buttons on phones", () => {
    const html = renderToStaticMarkup(createElement(PanelActions, { onCollapseAll: () => undefined }));
    const collapse = html.match(/<button [^>]*>Collapse all panels<\/button>/)![0];
    const jump = html.match(/<button [^>]*>Jump to traces<\/button>/)![0];
    expect(html.indexOf(collapse)).toBeLessThan(html.indexOf(jump));
    for (const button of [collapse, jump]) {
      expect(button).toContain('type="button"');
      expect(button).toContain("h-10");
    }
  });

  it("draws the actions only while a panel is open", () => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/dashboard/p1/tracing" }, localStorage: { getItem: (key: string) => (key === "uncoil.tracing.errorGroups" ? "open" : "closed") } });
    expect(renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }))).toContain(">Collapse all panels<");
    vi.stubGlobal("window", { location: { search: "", pathname: "/dashboard/p1/tracing" }, localStorage: { getItem: () => "closed" } });
    expect(renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }))).not.toContain("Collapse all panels");
  });
});

it("builds the facet request from the filters only and never from the default list request", () => {
  const list = traceRequestParams({ range: "7d", status: "error", page: "2", pageSize: "50", sort: "cost", dir: "asc" }, 1_000_000_000);
  expect(list.has("facets")).toBe(false);
  const facets = facetsRequestParams(list);
  expect(facets.get("facets")).toBe("only");
  expect(facets.get("status")).toBe("error");
  expect(facets.get("from")).toBe(list.get("from"));
  for (const key of ["page", "pageSize", "sort", "dir"]) expect(facets.has(key)).toBe(false);
  // Page changes do not change the facet request.
  const other = traceRequestParams({ range: "7d", status: "error", page: "3", pageSize: "50" }, 1_000_000_000);
  expect(facetsRequestParams(other).toString()).toBe(facets.toString());
});

it("forwards the terminal failure filter and exposes a removable chip", () => {
  vi.stubGlobal("window", { location: { search: "?sessionId=s1&failedOnly=1", pathname: "/dashboard/p1/tracing" } });
  const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
  expect(html).toContain('aria-label="Remove filter Failed only"');
});

it("sends failed-only on list requests and refreshes and removes it when cleared", () => {
  const query = { sessionId: "s1", failedOnly: "1", range: "90d", page: "2", trace: "r1" };
  const params = traceRequestParams(listQuery(query), 1_800_000_000_000);
  expect(params.get("failedOnly")).toBe("1");
  expect(params.get("sessionId")).toBe("s1");
  expect(params.has("trace")).toBe(false);
  const refresh = new URLSearchParams(params);
  refresh.set("to", "1800000001000");
  expect(refresh.get("failedOnly")).toBe("1");
  const cleared = traceRequestParams(listQuery({ sessionId: "s1", range: "90d" }), 1_800_000_000_000);
  expect(cleared.has("failedOnly")).toBe(false);
  expect(cleared.has("page")).toBe(false);
});

describe("first list request preferences", () => {
  afterEach(() => vi.unstubAllGlobals());
  const stored: Record<string, string> = { "uncoil.tracing.columns": JSON.stringify(["startedAt", "llmCalls"]), "uncoil.tracing.errorGroups": "closed" };
  const renderWith = (projectId: string, search = "") => {
    vi.stubGlobal("window", { location: { search, pathname: `/dashboard/${projectId}/tracing` }, localStorage: { getItem: (key: string) => stored[key] ?? null } });
    return renderToStaticMarkup(createElement(TracingExplorer, { projectId, initialQuery: {} }));
  };
  const headers = (html: string) => [...html.matchAll(/<th scope="col"[^>]*>(?:<button[^>]*>)?([^<]*)/g)].map((m) => m[1]).filter(Boolean);

  // The list request is built on the first render; preferences read later would cancel it and send a second one.
  it("builds the first render from the remembered columns and closed error groups", () => {
    const html = renderWith("p1");
    expect(headers(html)).toEqual(["Start time", "LLM calls"]);
    expect(html).toMatch(/aria-expanded="false"[^>]*>.*?Error groups/);
  });

  it("lets columns in the URL win over the remembered ones", () => {
    expect(headers(renderWith("p1", `?columns=${encodeURIComponent(JSON.stringify(["startedAt", "cost"]))}`))).toEqual(["Start time", "Cost"]);
  });

  it("keeps the server-rendered demo on the defaults so hydration matches", () => {
    const html = renderWith("demo");
    expect(headers(html)).toContain("Trace name");
    expect(html).toMatch(/aria-expanded="true"[^>]*>.*?Error groups/);
  });
});

describe("side panels returning to a view", () => {
  afterEach(() => dashboardCache.clear());
  const params = new URLSearchParams({ from: "1000", to: "120000", status: "error" });
  const paths = { totalPaths: 1, totalRuns: 3, paths: [{ id: "path1", agent: "kept-agent", steps: ["tool:search"], truncated: false, runs: 3, share: 1, successRate: 1, p50DurationMs: 10, p95DurationMs: 20, avgCostUsd: 0 }] };
  const versions = { agents: [{ agent: "kept-versions-agent", versions: [{ id: "v1", number: 1, startedAt: "2026-01-01T00:00:00Z", runs: 3, successRate: 1, p50DurationMs: 10, avgCostUsd: 0, prompts: [] }] }] };
  const renderPaths = (projectId: string, scope: string | null, panelParams = params) => renderToStaticMarkup(createElement(AuthIdentityContext.Provider, { value: scope },
    createElement(PathsPanel, { projectId, params: panelParams, open: true, onToggle: () => undefined, onSelect: () => undefined })));
  const renderVersions = (projectId: string, scope: string | null) => renderToStaticMarkup(createElement(AuthIdentityContext.Provider, { value: scope },
    createElement(VersionsPanel, { projectId, params, open: true, clock: 0, onToggle: () => undefined, onSelect: () => undefined })));

  it("paints the last answer for the same project, filters and account at once, and nothing for others", () => {
    dashboardCache.put(null, `/api/projects/p1/traces/paths?${pathsRequest(params)}`, paths);
    dashboardCache.put(null, `/api/projects/p1/traces/versions?${versionsRequest(params)}`, versions);
    expect(renderPaths("p1", null)).toContain("kept-agent");
    expect(renderVersions("p1", null)).toContain("kept-versions-agent");
    expect(renderPaths("p2", null)).toContain("Loading paths");
    expect(renderPaths("p1", "u2:o2")).toContain("Loading paths");
    expect(renderPaths("p1", null, new URLSearchParams({ from: "1000", to: "120000", status: "healthy" }))).toContain("Loading paths");
    expect(renderVersions("p2", null)).toContain("Loading prompt versions");
  });
});

describe("listViewKey", () => {
  it("finds the same kept list for a relative range after time moved on, and keeps fixed windows apart", () => {
    const relative = { range: "24h", status: "error" };
    const earlier = listViewKey("p1", traceRequestParams(relative, 1_000_000_000), relative);
    const later = listViewKey("p1", traceRequestParams(relative, 1_000_090_000), relative);
    expect(later).toBe(earlier);
    expect(listViewKey("p2", traceRequestParams(relative, 1_000_000_000), relative)).not.toBe(earlier);
    const longer = { range: "90d", status: "error" };
    expect(listViewKey("p1", traceRequestParams(longer, 1_000_000_000), longer)).not.toBe(earlier);
    const fixedA = { from: "1000", to: "2000" };
    const fixedB = { from: "1000", to: "3000" };
    expect(listViewKey("p1", traceRequestParams(fixedA, 5_000), fixedA)).not.toBe(listViewKey("p1", traceRequestParams(fixedB, 5_000), fixedB));
  });
});

describe("facet counts belong to one exact query", () => {
  const input = { range: "90d" } as const;
  const at = (q: Record<string, string>, now: number, scope = "u1", project = "p1") =>
    facetsIdentityKey(scope, project, facetsRequestParams(traceRequestParams({ ...q }, now)), q as never);
  const old = { identity: at({ range: "90d" }, 1_000_000_000), counts: { traceName: [{ value: "ONLY_OLD_VIEW", count: 7 }] } as never };

  it("shows the counts for the identical query, even when the clock moved", () => {
    expect(facetsFor(old, at({ range: "90d" }, 1_000_900_000))).toBe(old.counts);
  });
  it("shows nothing for another filter, range, project, environment or sign-in", () => {
    for (const other of [at({ range: "90d", status: "error" }, 1_000_000_000), at({ range: "7d" }, 1_000_000_000),
      at({ range: "90d" }, 1_000_000_000, "u1", "p2"), at({ range: "90d", environment: "staging" }, 1_000_000_000),
      at({ range: "90d" }, 1_000_000_000, "u2")]) {
      expect(facetsFor(old, other)).toEqual({});
    }
  });
  it("shows nothing before any counts have loaded", () => {
    expect(facetsFor(null, at(input, 1))).toEqual({});
  });
  it("keeps explicit custom windows apart", () => {
    expect(at({ range: "custom", from: "2026-01-01", to: "2026-01-02" }, 1)).not.toBe(at({ range: "custom", from: "2026-01-03", to: "2026-01-04" }, 1));
  });
});

describe("a project without any run", () => {
  const empty = { rows: [], total: 0, page: 0, pageSize: 50, histogram: { bucketSeconds: 3600, buckets: [] }, range: { from: 0, to: 1 } };
  const open = (search: string, query: Record<string, string>) => {
    vi.stubGlobal("window", { location: { search, pathname: "/dashboard/quiet/tracing" } });
    dashboardCache.put(null, listViewKey("quiet", traceRequestParams(query, Date.now()), query), empty);
    return renderToStaticMarkup(createElement(TracingExplorer, { projectId: "quiet", initialQuery: {} }));
  };
  afterEach(() => vi.unstubAllGlobals());

  it("shows only the next step, without filters, numbers or a search box", () => {
    const html = open("", { range: "90d" });
    expect(html).toContain("No traces yet");
    expect(html).toContain("Copy setup prompt");
    for (const part of ["trace-search", 'aria-label="Filters"', "Error rate", "trace-toolbar"]) expect(html).not.toContain(part);
  });

  it.each([
    ["a filter", "?status=error", { range: "90d", status: "error" }],
    ["a shorter time range", "?range=1h", { range: "1h" }],
  ])("keeps the controls when %s can be what hides the runs", (_, search, query) => {
    const html = open(search, query as Record<string, string>);
    expect(html).not.toContain("No traces yet");
    expect(html).toContain("trace-search");
  });
});
