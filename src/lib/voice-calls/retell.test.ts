import { describe, expect, test } from "vitest";
import { retellCall } from "./retell.ts";

describe("a Retell call", () => {
  const base = { call_id: "c1", start_timestamp: 1000, end_timestamp: 9000 };

  test("a line that is busy is a normal ending, a call that could not be placed is not", () => {
    expect(retellCall({ ...base, disconnection_reason: "dial_busy" })?.platformError).toBeUndefined();
    expect(retellCall({ ...base, disconnection_reason: "user_hangup" })?.platformError).toBeUndefined();
    expect(retellCall({ ...base, disconnection_reason: "error_llm_websocket_open" })?.platformError).toMatch(/error_llm_websocket_open/);
  });

  test("the agent's storage setting decides which text is taken", () => {
    const text = { transcript_with_tool_calls: [{ role: "user", content: "I'm Ann Lee" }], scrubbed_transcript_with_tool_calls: [{ role: "user", content: "I'm [name]" }], call_analysis: { call_summary: "Ann called" } };
    const words = (setting: string) => retellCall({ ...base, ...text, data_storage_setting: setting })!.steps.map((step) => (step as { text: string }).text);
    expect(words("everything")).toEqual(["I'm Ann Lee"]);
    expect(words("everything_except_pii")).toEqual(["I'm [name]"]);
    expect(words("basic_attributes_only")).toEqual([]);
    expect(retellCall({ ...base, ...text, data_storage_setting: "basic_attributes_only" })?.summary).toBeUndefined();
    // The summary has no cleaned version.
    expect(retellCall({ ...base, ...text, data_storage_setting: "everything_except_pii" })?.summary).toBeUndefined();
    expect(retellCall({ ...base, ...text })?.summary).toBe("Ann called");
  });
});
