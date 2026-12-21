import { describe, expect, it } from "vitest";
import { classifyRepeatedCalls, type EvidenceItem, type EvidenceSpan } from "./evidence-classifier";
import { sanitizePromptText } from "./prompt-sanitize";

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1) + seconds * 1000).toISOString();
const call = (n: number, over: Partial<EvidenceSpan> = {}): EvidenceSpan => ({
  spanId: `t${n}`, spanType: "tool_call", toolName: "lookup_order", input: '{"id":7}', output: '{"order":7,"shipped":true}', createdAt: at(n), ...over,
});
const kinds = (items: EvidenceItem[]) => items.map((item) => `${item.class}:${item.kind}`);

describe("sanitizePromptText identifiers and split credentials", () => {
  it("keeps run and trace ids with numeric parts unchanged", () => {
    expect(sanitizePromptText("run_1766123456789")).toBe("run_1766123456789");
    expect(sanitizePromptText("trace-1234-5678")).toBe("trace-1234-5678");
  });

  it("hides a token split by a soft hyphen", () => {
    const shy = String.fromCharCode(173);
    const out = sanitizePromptText(`ghp_AAAAAAAAAAAA${shy}BBBBBBBBBBBB`);
    expect(out).not.toContain("AAAA");
    expect(out).not.toContain("BBBB");
    expect(out).toContain("[REDACTED_GITHUB_TOKEN]");
  });
});

describe("classifyRepeatedCalls with empty outputs", () => {
  it("does not read three calls with an output of {} or [] as identical repeats", () => {
    for (const output of ["{}", "[]"]) {
      const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { output })));
      expect(kinds(items)).not.toContain("recorded_observation:identical_repeat");
      expect(kinds(items)).toContain("missing_evidence:unknown_payload");
    }
  });
});
