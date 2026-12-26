import { describe, expect, it } from "vitest";
import { callToOtlp, type VoiceCall } from "./call";
import { spokenLines } from "./spoken";

const START = Date.UTC(2026, 11, 1, 9);
const turn = (speaker: "agent" | "caller", text: string, at: number) => ({ kind: "turn" as const, speaker, text, startMs: START + at, endMs: START + at + 500 });
const call = (result: string): VoiceCall => ({
  platform: "retell", id: "c1", agentName: "Booking line", startMs: START, endMs: START + 9000, endedReason: "hangup", summary: "The caller booked Tuesday.", details: {},
  steps: [turn("caller", "Tuesday at ten?", 1000), { kind: "tool", name: "book_slot", input: "{}", output: result, startMs: START + 2000, endMs: START + 2000 }, turn("agent", "You're booked.", 3000), turn("caller", "Bye", 4000)],
});
const spans = (result: string) => callToOtlp(call(result)).resourceSpans[0].scopeSpans[0].spans as { name: string; attributes: { key: string; value: { stringValue: string } }[] }[];
const value = (span: { attributes: { key: string; value: { stringValue: string } }[] }, key: string) => span.attributes.find((item) => item.key === key)?.value.stringValue;

describe("the words of a call in its steps", () => {
  it("reads the steps a call is stored as back as the conversation", () => {
    const lines = spans('{"success":true}').slice(0, -1).flatMap((span) => spokenLines({ traceName: span.name, toolName: value(span, "tool.name"), input: value(span, "input.value"), output: value(span, "output.value") }));
    expect(lines).toEqual([{ who: "Caller", text: "Tuesday at ten?" }, { who: "Agent", text: "You're booked." }, { who: "Caller", text: "Bye" }]);
  });

  it("lists what the caller asked for before the tool it led to", () => {
    expect(spans('{"success":true}').map((span) => span.name)).toEqual(["caller", "book_slot", "agent reply", "caller", "Booking line"]);
  });

  it("shows no words for other steps, and cuts very long ones", () => {
    expect(spokenLines({ traceName: "my-agent", input: "a", output: "b" })).toEqual([]);
    expect(spokenLines({ traceName: "caller", toolName: "caller", input: "a" })).toEqual([]);
    expect(spokenLines({ traceName: "caller", input: "word ".repeat(1000) })[0].text).toHaveLength(281);
  });
});

describe("the outcome text of a call", () => {
  it("keeps the platform's summary as the outcome of a call that worked", () => {
    expect(value(spans('{"success":true}').at(-1)!, "output.value")).toBe("The caller booked Tuesday.");
  });

  it("shows what the agent said after the failure instead of a summary that calls it booked", () => {
    const root = spans('{"success":false,"message":"Taken"}').at(-1)!;
    expect(value(root, "output.value")).toBe("You're booked.");
    expect(value(root, "call.platform_summary")).toBe("The caller booked Tuesday.");
  });

  it("falls back to the agent's last words when it said nothing after the failure, never to the summary", () => {
    const cut = call('{"success":false,"message":"Taken"}');
    cut.steps = [turn("agent", "One moment.", 500), ...cut.steps.slice(0, 2)];
    const root = (callToOtlp(cut).resourceSpans[0].scopeSpans[0].spans as ReturnType<typeof spans>).at(-1)!;
    expect(value(root, "output.value")).toBe("One moment.");
  });
});
