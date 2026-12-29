// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { STATUS_LABELS, StatusCell } from "./status-cell";

const clean = { errorCount: 0 };
const html = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(StatusCell, { row: clean, ...props } as never));
const text = (markup: string) => markup.replace(/<[^>]*>/g, "");

describe("StatusCell vocabulary", () => {
  it("reads one label per state", () => {
    expect(text(html({}))).toBe(STATUS_LABELS.completed);
    expect(text(html({ row: { errorCount: 2 } }))).toBe("2 errors");
    expect(text(html({ row: { errorCount: 1 } }))).toBe("1 error");
    expect(text(html({ row: { errorCount: 2, recovered: true } }))).toBe("2 failed steps");
    expect(text(html({ row: { errorCount: 1, running: 1 } }))).toBe("running · 1 failed step");
    expect(text(html({ row: { errorCount: 0, running: 1 }, checksLoaded: false }))).toBe("running");
    expect(text(html({ row: { errorCount: 0, unfinished: 1 } }))).toBe("not finished");
    expect(text(html({ row: { errorCount: 1, unfinished: 1 } }))).toBe("1 error");
    expect(text(html({ failedCheck: "accuracy" }))).toBe("check failed");
    expect(text(html({ checksIncomplete: true }))).toBe("check partial");
    expect(text(html({ passedChecks: ["accuracy"] }))).toBe("checks passed");
    expect(text(html({ checksLoaded: false }))).toBe("loading");
  });

  it("never reads passed for a run without a recorded check, and keeps the unchecked title", () => {
    const unchecked = html({});
    expect(text(unchecked)).toBe("completed");
    expect(unchecked).not.toMatch(/passed/i);
    expect(unchecked).toContain("unchecked");
    expect(text(html({ checksIncomplete: true, passedChecks: ["accuracy"] }))).not.toBe("checks passed");
    expect(text(html({ failedCheck: "accuracy", passedChecks: ["format"] }))).toBe("check failed");
    for (const label of [STATUS_LABELS.completed, STATUS_LABELS.loading, STATUS_LABELS.checkFailed, STATUS_LABELS.checkPartial]) expect(label).not.toMatch(/passed|done|\bok\b/);
  });
});
