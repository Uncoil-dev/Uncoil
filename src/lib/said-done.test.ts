import { describe, expect, it } from "vitest";
import { findDoneClaim, findSaidDoneDidNothing, type DoneSpan } from "./said-done";

const span = (spanId: string, spanType: string, createdAt: string, output: string | undefined, extra: Partial<DoneSpan> = {}): DoneSpan =>
  ({ spanId, spanType, createdAt, output, failed: false, contentRecorded: true, ...extra });
const answer = (text: string) => span("final", "llm_call", "2026-01-01T00:00:09Z", text);

describe("findSaidDoneDidNothing", () => {
  it("flags a completion claim in a run with no tool steps", () => {
    expect(findSaidDoneDidNothing([answer("I've updated your address.")])).toEqual({ spanId: "final", claim: "I've updated" });
  });

  it("flags a claim when every tool step failed or came back empty", () => {
    const spans = [span("t1", "tool_call", "2026-01-01T00:00:01Z", "", { failed: true }), span("t2", "tool_call", "2026-01-01T00:00:02Z", "[]"), answer("All set.")];
    expect(findSaidDoneDidNothing(spans)?.claim).toBe("All set");
  });

  it("does not flag when a tool step succeeded with a result", () => {
    const spans = [span("t1", "tool_call", "2026-01-01T00:00:01Z", '{"ok":true}'), answer("I have sent the email.")];
    expect(findSaidDoneDidNothing(spans)).toBeNull();
  });

  it("judges the latest LLM step that has output", () => {
    const spans = [span("early", "llm_call", "2026-01-01T00:00:01Z", "I've saved it."), span("late", "llm_call", "2026-01-01T00:00:05Z", "Here is a summary."), span("empty", "llm_call", "2026-01-01T00:00:08Z", "")];
    expect(findSaidDoneDidNothing(spans)).toBeNull();
  });

  it("returns null without any LLM output", () => {
    expect(findSaidDoneDidNothing([span("t1", "tool_call", "2026-01-01T00:00:01Z", "x")])).toBeNull();
  });

  it("returns null when content was not recorded on the answer or a tool", () => {
    expect(findSaidDoneDidNothing([span("final", "llm_call", "2026-01-01T00:00:09Z", "Done!", { contentRecorded: false })])).toBeNull();
    expect(findSaidDoneDidNothing([span("t1", "tool_call", "2026-01-01T00:00:01Z", undefined, { contentRecorded: false }), answer("Done!")])).toBeNull();
  });

  it("returns null when the final LLM step itself failed", () => {
    expect(findSaidDoneDidNothing([span("final", "llm_call", "2026-01-01T00:00:09Z", "Done!", { failed: true })])).toBeNull();
  });
});

describe("findDoneClaim", () => {
  it.each([
    ["I have deleted the file", "I have deleted"],
    ["The ticket has been closed. The invoice has been refunded.", "has been refunded"],
    ["Booked successfully for Friday", "successfully"],
    ["The task is complete", "task is complete"],
    ["Done. Anything else?", "Done."],
  ])("matches %s", (text, claim) => expect(findDoneClaim(text)).toBe(claim));

  it.each([
    "I will update your address now.",
    "Let me know when you're done.",
    "I couldn't update your address.",
    "I was unable to send it, so I've not changed anything.",
    "I failed to save the file.",
  ])("ignores future, offer or negative phrasing: %s", (text) => expect(findDoneClaim(text)).toBeNull());
});
