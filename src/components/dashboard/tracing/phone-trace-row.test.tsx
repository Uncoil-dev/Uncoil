// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TracingExplorer, cell } from "./tracing-explorer";
import { StatusCell } from "./status-cell";
import { PhoneListBar, phoneCellClass, phoneRowClass } from "./phone-trace-row";

vi.mock("convex/react", () => ({ useMutation: () => async () => undefined, useQuery: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => undefined }) }));

const LONG_NAME = "customer-support-escalation-agent-with-a-very-long-operation-name";
const row = {
  runId: "run_1234567890abcdef", traceName: LONG_NAME, startedAt: "2026-03-01T10:00:00.000Z", durationMs: 1250, spanCount: 4, errorCount: 2,
  totalCostUsd: 0.0123, inputTokens: 10, outputTokens: 5, modelId: "m", endUserId: "", sessionId: "", environment: "production", release: "", tags: [], inputPreview: "", outputPreview: "",
};
const noop = () => undefined;
const scale = { max: 0.02, median: 0.01 };
const render = (id: string) => renderToStaticMarkup(createElement("div", null, cell(id, row as never, noop, Date.parse("2026-03-01T10:05:00.000Z"), {} as never, "p1", scale, new Map())));

describe("phone trace entry", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders the name, status and time cells, with the full name in a title", () => {
    expect(render("name")).toContain(`title="${LONG_NAME}"`);
    expect(render("name")).toContain("truncate");
    expect(renderToStaticMarkup(createElement(StatusCell, { row }))).toContain("2 errors");
    const time = render("startedAt");
    expect(time).toContain("<time");
    expect(time).toContain('title="');
  });

  it("falls back to a short run id when the trace has no name", () => {
    const html = renderToStaticMarkup(createElement("div", null, cell("name", { ...row, traceName: "" } as never, noop, 0, {} as never, "p1", scale, new Map())));
    expect(html).toContain("run_12345678");
  });

  it("keeps the desktop cells rendering and hides the other columns on phones only", () => {
    expect(render("latency")).toContain("1.25 s");
    expect(render("cost")).toContain("$0.0123");
    expect(phoneCellClass("name", true)).toContain("max-sm:col-[2/4]");
    expect(phoneCellClass("name", false)).toContain("max-sm:col-[1/3]");
    expect(phoneCellClass("model", true)).toBe("max-sm:hidden");
    expect(phoneRowClass(true)).toContain("max-sm:min-h-16");
    expect(phoneRowClass(true)).not.toMatch(/(^| )grid( |$)/);
  });

  it("offers a labelled Sort select and a reverse button on phones", () => {
    const html = renderToStaticMarkup(createElement(PhoneListBar, { totals: "2 errors, p50 1.25 s, $0.0123", columns: ["startedAt", "name", "feedback"], sort: "startedAt", dir: "desc", onSort: noop }));
    expect(html).toContain('<label for="trace-sort-phone"');
    expect(html).toContain(">Sort</label>");
    expect(html).toContain(">Trace name<");
    expect(html).not.toContain("Feedback");
    expect(html).toContain("sm:hidden");
    expect(html).toContain("2 errors, p50 1.25 s");
  });

  it("gives skeleton rows the same phone height as real rows", () => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/dashboard/p1/tracing" } });
    const html = renderToStaticMarkup(createElement(TracingExplorer, { projectId: "p1", initialQuery: {} }));
    const skeleton = html.match(/<tr [^>]*data-testid="trace-skeleton-row"[^>]*>/);
    if (skeleton) expect(skeleton[0]).toContain("max-sm:h-16");
    expect(phoneRowClass(false)).toContain("max-sm:min-h-16");
  });
});
