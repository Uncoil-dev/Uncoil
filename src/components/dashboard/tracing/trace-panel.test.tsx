import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery: () => undefined }));
import { copyWithFlag, TracePanel } from "./trace-panel";

const panel = (extra: { hasPrev?: boolean; hasNext?: boolean }) => renderToStaticMarkup(createElement(TracePanel, {
  projectId: "p1", runId: "run_1", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {}, ...extra,
}));

describe("TracePanel navigation", () => {
  it("disables Previous trace on the first row and Next trace on the last", () => {
    const first = panel({ hasPrev: false, hasNext: true });
    expect(first).toMatch(/aria-label="Previous trace" disabled=""/);
    expect(first).not.toMatch(/aria-label="Next trace" disabled=""/);
    expect(panel({ hasPrev: true, hasNext: false })).toMatch(/aria-label="Next trace" disabled=""/);
  });

  it("names the JSON download button", () => {
    expect(panel({})).toContain('aria-label="Download trace as JSON"');
  });
});

describe("copyWithFlag", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("does not flag Copied when the clipboard write is rejected", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("blocked")) } });
    const flag = vi.fn();
    expect(await copyWithFlag("x", flag)).toBe(false);
    expect(flag).not.toHaveBeenCalled();
  });

  it("flags Copied after a successful write", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.resolve() } });
    const flag = vi.fn();
    expect(await copyWithFlag("x", flag)).toBe(true);
    expect(flag).toHaveBeenCalledWith(true);
    vi.useRealTimers();
  });
});
