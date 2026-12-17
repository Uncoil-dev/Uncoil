// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GroupExplorer, fetchGroupList, groupCsv, groupNameFilters, groupRequestParams, patchGroupQuery } from "./group-explorer";

vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => {} }) }));
vi.mock("convex/react", () => ({ useQuery: () => undefined, useMutation: () => async () => undefined }));

const literal = "alpha, O'Brien 50% 日本";
const query = { traceName: encodeURIComponent(literal) + ",beta", not_traceName: "beta", range: "30d", sort: "runs", dir: "asc", evals: "1", environment: "prod", page: "2" };
const row = { id: "S1", other: "u", runs: 1, failedRuns: 0, totalCostUsd: 3, inputTokens: 30, outputTokens: 12, firstSeenAt: "a", lastSeenAt: "b", environment: "prod", topModel: "m" };

describe("session investigation context", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("renders decoded chips and removes each name independently, resetting the page", () => {
    const html = renderToStaticMarkup(<GroupExplorer projectId="p" kind="session" initialQuery={query} />);
    expect(html).toContain("Trace name: alpha, O");
    expect(html).toContain("Trace name not: beta");
    const chips = groupNameFilters(query);
    const next = patchGroupQuery(query, chips[1].patch);
    expect(next.traceName).toBe(encodeURIComponent(literal));
    expect(next.not_traceName).toBe("beta");
    expect(next.page).toBeUndefined();
    expect(patchGroupQuery(query, chips[2].patch).not_traceName).toBeUndefined();
  });
  it("forwards filters on list fetch and refresh and keeps detail out of the list request", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ rows: [row], total: 1 }));
    vi.stubGlobal("fetch", fetcher);
    const params = groupRequestParams({ ...query, id: "S1", q: "u" }, 1_800_000_000_000);
    await fetchGroupList("/api/projects/p/groups/session", params, "sessions");
    await fetchGroupList("/api/projects/p/groups/session", params, "sessions");
    const url = new URL(fetcher.mock.calls[0][0] as string, "http://localhost");
    expect(url.searchParams.get("traceName")).toBe(query.traceName);
    expect(url.searchParams.get("not_traceName")).toBe("beta");
    expect(url.searchParams.get("q")).toBe("u");
    expect(url.searchParams.get("evals")).toBe("1");
    expect(url.searchParams.get("sort")).toBe("runs");
    expect(url.searchParams.has("id")).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const restored = groupRequestParams({ ...query, id: "" }, 1_800_000_000_000);
    expect(restored.toString()).toBe(groupRequestParams(query, 1_800_000_000_000).toString());
    expect(groupCsv("session", [row as never])).toContain('"S1"');
    expect(groupCsv("session", [])).not.toContain('"S1"');
  });
});
