import { expect, test } from "vitest";
import { callToOtlp } from "./call.ts";
import { vapiCall } from "./vapi.ts";

const START = Date.UTC(2026, 11, 1, 9);
const at = (seconds: number) => ({ time: START + seconds * 1000, secondsFromStart: seconds });
/** Shaped like the end-of-call report in Vapi's server message reference. */
const report = (result: string, extra: object = {}) => ({
  type: "end-of-call-report", endedReason: "customer-ended-call", cost: 0.12, timestamp: START + 31_000,
  startedAt: new Date(START).toISOString(), endedAt: new Date(START + 30_000).toISOString(),
  artifact: {
    messages: [
      { role: "system", message: "You are a booking agent.", ...at(0) },
      { role: "bot", message: "Hi, how can I help?", ...at(1), endTime: START + 2000 },
      { role: "user", message: "Tuesday at 10?", ...at(3), endTime: START + 4000 },
      { role: "tool_calls", message: "", toolCalls: [{ id: "t1", type: "function", function: { name: "bookAppointment", arguments: '{"day":"Tuesday"}' } }], ...at(5) },
      { role: "tool_call_result", toolCallId: "t1", name: "bookAppointment", result, ...at(7) },
      { role: "bot", message: "You're booked for Tuesday at 10.", ...at(8), endTime: START + 10_000 },
    ],
  },
  analysis: { summary: "Booked Tuesday." }, assistant: { name: "Nord Clinic" }, call: { id: "v-1", type: "inboundPhoneCall" }, ...extra,
});
const spansOf = (message: object) => callToOtlp(vapiCall(message)!).resourceSpans[0].scopeSpans[0].spans as { name: string; status?: { code: number; message: string }; startTimeUnixNano: string; endTimeUnixNano: string }[];

test("a booking Vapi got no result for fails the call and keeps the time the tool took", () => {
  const spans = spansOf(report("No result returned."));
  expect(spans.map((span) => span.name)).toEqual(["agent reply", "caller", "bookAppointment", "agent reply", "Nord Clinic"]);
  expect(spans[2].status).toEqual({ code: 2, message: "No result returned. The agent told the caller it was done." });
  expect(Number(spans[2].endTimeUnixNano) - Number(spans[2].startTimeUnixNano)).toBe(2e9);
  expect(spans[4].status?.message).toBe("bookAppointment failed: No result returned. The agent told the caller it was done.");
  expect(JSON.stringify(spans)).not.toContain("You are a booking agent");
});

test("a booking that worked is a finished call, with Vapi's cost in dollars", () => {
  expect(spansOf(report('{"id":"b1","status":"confirmed"}')).some((span) => span.status)).toBe(false);
  expect(vapiCall(report("ok"))?.costUsd).toBe(0.12);
});

test.each([
  ["call.in-progress.error-vapifault-openai-llm-failed", true], ["assistant-not-found", true], ["twilio-failed-to-connect-call", true],
  ["customer-ended-call", false], ["silence-timed-out", false], ["voicemail", false], ["call.in-progress.twilio-completed-call", false],
  ["call.ringing.sip-inbound-caller-hungup-before-call-connect", false], ["call.ringing.hook-executed-transfer", false],
])("an ending of %s counts as broken: %s", (endedReason, broken) => {
  expect(Boolean(vapiCall(report("ok", { endedReason }))?.platformError)).toBe(broken);
});

test("other messages are not calls", () => {
  expect(vapiCall({ type: "status-update", call: { id: "v-1" } })).toBeNull();
});
