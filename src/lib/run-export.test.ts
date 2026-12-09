import { describe, expect, test } from "vitest";
import { buildRunExport, scrubValue } from "./run-export";

const run = { runId: "r1", status: "failed", spanCount: 1, totalCostUsd: 0.02, startedAt: "2026-12-09T10:00:00Z" };
const base = { projectId: "p1", run, dashboardUrl: "https://uncoil.dev/dashboard/p1/runs/r1", at: "2026-12-09T10:05:00Z" };

describe("scrubValue", () => {
  test("drops secret-looking keys at any depth and keeps the rest", () => {
    const out = scrubValue({ model: "gpt", headers: { Authorization: "Bearer abc", "x-trace": "1" }, list: [{ apiKey: "k", ok: true }] }, {});
    expect(out).toEqual({ model: "gpt", headers: { "x-trace": "1" }, list: [{ ok: true }] });
  });

  test("redacts emails with project rules, and still hides API keys when redaction is off", () => {
    expect(scrubValue("mail a@b.io", { redactionEnabled: true, redactionRules: ["email"] })).toBe("mail [REDACTED_EMAIL]");
    expect(scrubValue(`mail a@b.io key ${["sk", "live", "abcdefgh12"].join("_")}`, { redactionEnabled: false })).toBe("mail a@b.io key [REDACTED_API_KEY]");
  });
});

describe("buildRunExport", () => {
  test("parses JSON text, scrubs it and leaves out fields that are not on the allow list", () => {
    const body = buildRunExport({
      ...base,
      settings: { redactionEnabled: true, redactionRules: ["email"] },
      spans: [{ spanId: "s1", spanType: "llm", input: JSON.stringify({ prompt: "hi a@b.io", token: "t" }), output: "plain", errorMessage: "", projectId: "p1", attachments: "[secret blob]" }],
    });
    const span = body.spans[0];
    expect(span.input).toEqual({ prompt: "hi [REDACTED_EMAIL]" });
    expect(span.output).toBe("plain");
    expect(span).not.toHaveProperty("attachments");
    expect(span).not.toHaveProperty("projectId");
    expect(body.run.id).toBe("r1");
  });

  test("caps the span list and says so", () => {
    const spans = Array.from({ length: 501 }, (_, i) => ({ spanId: `s${i}` }));
    const body = buildRunExport({ ...base, settings: {}, spans });
    expect(body.spans).toHaveLength(500);
    expect(body.spansTruncated).toBe(true);
  });
});
