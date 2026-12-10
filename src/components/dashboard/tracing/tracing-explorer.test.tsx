// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TracingExplorer } from "./tracing-explorer";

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
