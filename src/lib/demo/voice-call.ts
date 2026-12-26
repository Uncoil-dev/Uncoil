import { DEMO_PROJECT_ID } from "./demo-config";
import type { DemoSpan } from "./demo-project";

/**
 * One made-up phone call in the public demo: the booking tool fails and the agent tells the caller it worked.
 *
 * Its id never changes, so a link to it keeps working, while the other demo runs age out after 90 days. The steps
 * have the shape a finished call from a voice platform is stored in: one step per agent reply (the input is what the
 * caller said, the output what the agent said), one per tool, and the cost on the call itself.
 */
export const DEMO_VOICE_RUN_ID = "demo_failed_booking_call";
export const DEMO_VOICE_AGENT = "Example Salon booking line";
export const DEMO_VOICE_TAGS = ["voice", "client:Example Salon"];

const ASKED = "Hi, can I get a haircut on Tuesday at ten?";
const SAID = "You're booked for Tuesday at ten. See you then!";
const REASON = "That time is already taken";
const SLOT = JSON.stringify({ day: "Tuesday", time: "10:00", service: "haircut" });

export function demoVoiceSpans(startMs: number): DemoSpan[] {
  const step = (spanId: string, atMs: number, latencyMs: number, values: Partial<DemoSpan>): DemoSpan => ({
    spanId: `demo_voice_${spanId}`, runId: DEMO_VOICE_RUN_ID, projectId: DEMO_PROJECT_ID, spanType: "internal", input: "", output: "", attachments: "[]",
    latencyMs, costUsd: 0, modelId: "", toolName: "", parentSpanId: "demo_voice_call", metadata: "{}", sessionId: "", endUserId: "", environment: "production", release: "",
    tags: DEMO_VOICE_TAGS, traceName: "agent reply", inputTokens: 0, outputTokens: 0, ttftMs: 0, retryCount: 0, errorType: "", errorMessage: "",
    isStreamChunk: false, streamSequence: 0, streamFinal: true, payloadFormat: "json", stackTrace: "", timedOut: false, timeoutMs: 0,
    startMs: startMs + atMs, createdAt: new Date(startMs + atMs).toISOString().slice(0, 19).replace("T", " "), ...values,
  });
  return [
    step("call", 0, 23_000, {
      parentSpanId: "", traceName: DEMO_VOICE_AGENT, spanType: "error", costUsd: 0.054, input: ASKED,
      output: `${SAID}\nGoodbye!`,
      errorType: "SaidDoneButFailed", errorMessage: `book_appointment failed: ${REASON}. The agent told the caller it was done.`,
      metadata: JSON.stringify({ "call.ended_reason": "user_hangup", "call.direction": "inbound", "call.platform_says_successful": "true", "call.caller_sentiment": "Positive" }),
    }),
    step("greeting", 1_000, 3_200, { output: "Hi, this is the Example Salon booking line. How can I help?" }),
    step("request", 5_000, 3_000, { traceName: "caller", input: ASKED }),
    step("check", 9_000, 0, { spanType: "tool_call", toolName: "check_availability", traceName: "check_availability", input: SLOT, output: JSON.stringify({ available: true }) }),
    step("book", 10_000, 0, {
      spanType: "error", toolName: "book_appointment", traceName: "book_appointment", input: SLOT, output: JSON.stringify({ success: false, message: REASON }),
      errorType: "ToolFailed", errorMessage: `${REASON}. The agent told the caller it was done.`,
    }),
    step("confirm", 12_000, 4_100, { output: SAID }),
    step("goodbye", 21_000, 900, { input: "Great, thanks. Bye!", output: "Goodbye!" }),
  ];
}
