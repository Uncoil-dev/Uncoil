// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TracingExplorer, listViewKey, traceRequestParams } from "./tracing-explorer";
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

  it("keeps paging controls at least 44px on phones", () => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    for (const label of ["Previous page", "Next page"]) {
      const button = html.match(new RegExp(`<button [^>]*aria-label="${label}"[^>]*>`))![0];
      expect(button).toContain("max-sm:h-11");
      expect(button).toContain("max-sm:w-11");
    }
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
