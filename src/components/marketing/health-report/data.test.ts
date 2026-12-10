import { describe, expect, it } from "vitest";
import { parseSpans } from "@/lib/health-report";
import { EXAMPLE_SPANS_JSON } from "@/lib/health-report";
import { fieldLines, FIELD_GROUPS, headlineFigures, previewFindings, SAMPLE_REPORT } from "./data";

describe("health report page data", () => {
  it("shows figures and ranked fixes that match the sample report", () => {
    const figures = headlineFigures(SAMPLE_REPORT);
    expect(figures[0][1]).toBe("360");
    expect(previewFindings(SAMPLE_REPORT)).toHaveLength(3);
    expect(previewFindings(SAMPLE_REPORT)[0].title).toBe(SAMPLE_REPORT.findings[0].title);
  });

  it("lists the fields the example file actually uses and the parser reads", () => {
    const listed = new Set<string>(FIELD_GROUPS.flatMap((g) => g.fields));
    const example = parseSpans(EXAMPLE_SPANS_JSON);
    expect(example.skipped).toBe(0);
    for (const key of Object.keys(JSON.parse(EXAMPLE_SPANS_JSON)[0])) if (key !== "spanId" && key !== "traceName") expect(listed.has(key)).toBe(true);
  });

  it("points every field group at lines of the example upload", () => {
    for (const g of FIELD_GROUPS) expect(fieldLines(EXAMPLE_SPANS_JSON, g.fields).length).toBeGreaterThan(0);
    expect(fieldLines(EXAMPLE_SPANS_JSON, ["runId"])).toEqual([2, 14]);
  });
});
