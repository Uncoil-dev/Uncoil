// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TracingExplorer, listViewKey, traceRequestParams } from "./tracing-explorer";
import { listQuery } from "./format";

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
