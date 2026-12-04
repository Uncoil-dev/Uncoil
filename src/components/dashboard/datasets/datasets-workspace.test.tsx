import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName, type FunctionReference } from "convex/server";

const row = { dataset: { _id: "d1", name: "support-questions", version: 4, access: "open" }, itemCount: 8, countCapped: false, withExpected: 6, fromTraces: 3, experimentCount: 2 };

vi.mock("convex/react", () => ({
  useQuery: (fn: FunctionReference<"query">) => {
    const name = getFunctionName(fn);
    return name === "datasets:overview" ? [row] : name === "datasets:items" ? { rows: [], more: false } : undefined;
  },
  useMutation: () => async () => null,
}));

const { DatasetsWorkspace, answerCoverage } = await import("./datasets-workspace");

describe("datasets workspace", () => {
  it("rounds answer coverage and handles an empty set", () => {
    expect(answerCoverage(8, 6)).toBe(75);
    expect(answerCoverage(3, 1)).toBe(33);
    expect(answerCoverage(0, 0)).toBe(0);
  });

  it("shows the selected dataset's counts and coverage", () => {
    const html = renderToStaticMarkup(<DatasetsWorkspace projectId="p1" />);
    expect(html).toContain("support-questions");
    expect(html).toContain("75% of rows have an expected answer");
    expect(html).toContain("With expected answer");
  });
});
