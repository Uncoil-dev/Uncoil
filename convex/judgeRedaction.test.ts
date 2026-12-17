import { describe, expect, it } from "vitest";
import { redactJudgeText } from "../src/lib/judge-redaction";

describe("judge diagnostic redaction", () => {
  it("preserves bounded diagnostics and masks adjacent sensitive values", () => {
    const id = "12345678-1234-4234-8234-123456789012";
    expect(redactJudgeText(`${id}, 2024-02-29T12:34:56Z a@example.test +1 (555) 123-4567`))
      .toBe(`${id}, 2024-02-29T12:34:56Z [REDACTED_EMAIL] +[REDACTED_PHONE]`);
    const key = "sk-" + "synthetic1234567890abcdef";
    const output = redactJudgeText(`é (${key})\n${id}`);
    expect(output.includes(key)).toBe(false);
    expect(redactJudgeText(output)).toBe(output);
  });
});
