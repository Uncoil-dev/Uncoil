import { describe, expect, it } from "vitest";
import { COLUMN_DEFS } from "./trace-columns";
import { csvColumnLabel, csvColumnValue, traceCsv, traceJson, type ExportTrace } from "./trace-csv";
const row: ExportTrace = { runId: "run-full-id", traceName: "test", startedAt: "2026-10-14 10:00:00", lastSeenAt: "2026-10-14 10:00:01", durationMs: 1234, totalCostUsd: 0.0000123456, spanCount: 3, errorCount: 1, inputTokens: 1001, outputTokens: 11, modelId: "model", endUserId: "u", sessionId: "s", environment: "production", release: "v1", tags: ["two words", "comma,tag"], inputPreview: '"input"', outputPreview: '"output"', llmCalls: 2, toolCalls: 1, slowestStepMs: 1000, avgStepMs: 400, ttftMs: 22, retries: 0, timeouts: 0, firstErrorType: "Timeout", firstErrorMessage: 'line, "quoted"\nnext', rootType: "agent", tools: "search", models: "model", feedback: "up", meta: { mode: "fast", formula: "=HYPERLINK(1)" } };
describe("selected-column CSV", () => {
  it("exports only selected columns in the displayed order", () => {
    expect(traceCsv(["name", "cost", "meta:mode"], [row])).toBe('"Trace name","Cost (USD)","Metadata: mode","Steps with unknown cost"\r\n"test","0.0000123456","fast","0"');
  });
  it("labels headers with their units so spreadsheet columns are unambiguous", () => {
    expect(csvColumnLabel("meta:customer.tier")).toBe("Metadata: customer.tier");
    expect(["latency", "ttftMs", "slowestStepMs", "avgStepMs"].map(csvColumnLabel)).toEqual(["Latency (ms)", "Time to first token (ms)", "Slowest step (ms)", "Average step (ms)"]);
    expect(csvColumnLabel("cost")).toBe("Cost (USD)");
    expect(["startedAt", "lastSeen"].map(csvColumnLabel)).toEqual(["Start time (UTC)", "Last seen (UTC)"]);
    expect(["steps", "tokens", "retries", "name"].map(csvColumnLabel)).toEqual(["Steps", "Tokens", "Retries", "Trace name"]);
  });
  it("covers every built-in column with a real nonempty value", () => {
    for (const def of COLUMN_DEFS) expect(csvColumnValue(def.id, row), def.id).not.toBe("");
  });
  it("preserves full ids, numeric precision, zeroes and UTC timestamps", () => {
    expect(csvColumnValue("traceId", row)).toBe(row.runId);
    expect(csvColumnValue("tokens", row)).toBe(1012);
    expect(csvColumnValue("retries", row)).toBe(0);
    expect(csvColumnValue("startedAt", row)).toBe("2026-10-14T10:00:00.000Z");
  });
  it("quotes commas, quotes, newlines and neutralizes spreadsheet formulas", () => {
    const csv = traceCsv(["firstErrorMessage", "meta:formula"], [row]);
    expect(csv).toContain('"line, ""quoted""\nnext"'); expect(csv).toContain('"\'=HYPERLINK(1)"');
  });
  it("keeps missing values empty and tags unambiguous", () => {
    expect(csvColumnValue("meta:absent", row)).toBe(""); expect(csvColumnValue("tags", row)).toBe(JSON.stringify(row.tags));
    expect(traceCsv(["bogus", "name", "name"], [row])).toBe('"Trace name"\r\n"test"');
  });
  it("leaves the tokens cell empty instead of NaN when token counts are missing", () => {
    const partial = { ...row, inputTokens: undefined, outputTokens: undefined } as unknown as ExportTrace;
    expect(csvColumnValue("tokens", partial)).toBe("");
    expect(csvColumnValue("tokens", { ...partial, inputTokens: 7 })).toBe(7);
  });
});
describe("selected-column JSON", () => {
  it("keeps column order, native types and real tag arrays", () => {
    const [out] = JSON.parse(traceJson(["name", "steps", "tags", "meta:mode"], [row]));
    expect(Object.keys(out)).toEqual(["name", "steps", "tags", "meta:mode"]);
    expect(out).toEqual({ name: "test", steps: 3, tags: ["two words", "comma,tag"], "meta:mode": "fast" });
  });
});

describe("status export", () => {
  it("marks a run that finished after a retry as recovered, not error", () => {
    expect(csvColumnValue("status", { ...row, errorCount: 1, recovered: 1 })).toBe("recovered");
    expect(csvColumnValue("status", { ...row, errorCount: 1 })).toBe("error");
    expect(csvColumnValue("status", { ...row, errorCount: 0 })).toBe("ok");
  });

  it("keeps the cost a number, empty when nothing is known, and counts the unknown steps last", () => {
    const rows = [{ totalCostUsd: 0.25, unknownCostSteps: 2 }, { totalCostUsd: 0, unknownCostSteps: 1 }] as ExportTrace[];
    expect(traceCsv(["cost"], rows)).toBe('"Cost (USD)","Steps with unknown cost"\r\n"0.25","2"\r\n"","1"');
    expect(JSON.parse(traceJson(["cost"], rows))).toEqual([{ cost: 0.25, unknownCostSteps: 2 }, { cost: null, unknownCostSteps: 1 }]);
  });
});
