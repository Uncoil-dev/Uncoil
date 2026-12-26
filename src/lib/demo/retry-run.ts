import { DEMO_PROJECT_ID } from "./demo-config";
import type { DemoSpan } from "./demo-project";

/**
 * One made-up run in the public demo whose first try failed and whose retry worked.
 *
 * Its id never changes, so a link to it keeps working, while the other demo runs age out after 90 days. The first try
 * is cut off at its output limit, so its JSON can't be read, and it still costs $0.02. The retry has a higher limit,
 * works and costs $0.03. Both tries are steps of the same $0.05 run, each with its model call inside.
 */
export const DEMO_RETRY_RUN_ID = "demo_retry_that_worked";
export const DEMO_RETRY_AGENT = "ticket-report";
export const DEMO_RETRY_USER = "user_maya";
export const DEMO_RETRY_SESSION = "sess_ticket_report";

const MODEL = "gpt-6.2-sol";
const TICKETS = 40;
const FIRST = { inputTokens: 5000, outputTokens: 1000, costUsd: 0.02 };
const SECOND = { inputTokens: 5000, outputTokens: 2000, costUsd: 0.03 };

// The step both tries repeat. Its request is the same, which is how a retry is recognised.
const WRITE = { spanType: "tool", toolName: "write_report", input: JSON.stringify({ tickets: TICKETS, format: "json" }) };

const SUBJECTS = [
  ["Late delivery", "The parcel is two days late and the customer wants a new date.", "Send the new delivery date"],
  ["Charged twice", "The card was charged twice for one order.", "Refund the second charge"],
  ["Sign-in problem", "The new password is refused after a reset.", "Unlock the account"],
  ["Wrong size", "The customer wants to swap the item for a larger one.", "Send a return label"],
  ["Missing invoice", "Last month's invoice is not in the billing history.", "Send the invoice again"],
] as const;

export function demoRetrySpans(startMs: number, release: string): DemoSpan[] {
  const asked = `Turn the ${TICKETS} open support tickets into a report. Return JSON.`;
  const report = JSON.stringify({ tickets: Array.from({ length: TICKETS }, (_, index) => {
    const [subject, summary, next_step] = SUBJECTS[index % SUBJECTS.length]!;
    return { id: `TCK-${4100 + index}`, subject, summary, next_step };
  }) });
  const cutOff = report.slice(0, Math.floor(report.length * FIRST.outputTokens / SECOND.outputTokens));
  const openTickets = JSON.stringify({ open: TICKETS, first: "TCK-4100", last: `TCK-${4099 + TICKETS}` });
  const messages = JSON.stringify([
    { role: "system", content: "Write one entry per ticket with its subject, a one line summary and the next step. Return only JSON." },
    { role: "user", content: asked },
    { role: "tool", content: openTickets },
  ]);
  const step = (spanId: string, atMs: number, latencyMs: number, values: Partial<DemoSpan>): DemoSpan => ({
    spanId: `demo_retry_${spanId}`, runId: DEMO_RETRY_RUN_ID, projectId: DEMO_PROJECT_ID, spanType: "llm", input: "", output: "", attachments: "[]",
    latencyMs, costUsd: 0, modelId: "", toolName: "", parentSpanId: "demo_retry_run", metadata: "{}", sessionId: DEMO_RETRY_SESSION, endUserId: DEMO_RETRY_USER,
    environment: "production", release, tags: ["retry"], traceName: DEMO_RETRY_AGENT, inputTokens: 0, outputTokens: 0, ttftMs: 0, retryCount: 0, errorType: "", errorMessage: "",
    isStreamChunk: false, streamSequence: 0, streamFinal: true, payloadFormat: "json", stackTrace: "", timedOut: false, timeoutMs: 0,
    startMs: startMs + atMs, createdAt: new Date(startMs + atMs).toISOString().slice(0, 19).replace("T", " "), ...values,
  });
  return [
    step("run", 0, 24_000, {
      spanType: "agent", parentSpanId: "", input: JSON.stringify([{ role: "user", content: asked }]), output: report,
      metadata: JSON.stringify({ account: "acct_northwind", customer_tier: "team" }),
    }),
    step("tickets", 100, 700, { spanType: "tool", toolName: "list_open_tickets", input: JSON.stringify({ status: "open" }), output: openTickets }),
    step("first_try", 1_000, 7_300, {
      ...WRITE, output: cutOff, errorType: "InvalidJSON",
      errorMessage: "The reply stopped at the 1,000 token output limit, so its JSON is incomplete and cannot be read.", metadata: JSON.stringify({ attempt: 1 }),
    }),
    step("first_model_call", 1_050, 7_200, {
      ...FIRST, parentSpanId: "demo_retry_first_try", modelId: MODEL, ttftMs: 520, input: messages, output: cutOff,
      metadata: JSON.stringify({ max_output_tokens: 1000, finish_reason: "length" }),
    }),
    step("second_try", 9_000, 14_900, { ...WRITE, output: report, metadata: JSON.stringify({ attempt: 2 }) }),
    step("second_model_call", 9_050, 14_800, {
      ...SECOND, parentSpanId: "demo_retry_second_try", modelId: MODEL, ttftMs: 540, input: messages, output: report,
      metadata: JSON.stringify({ max_output_tokens: 4000, finish_reason: "stop" }),
    }),
  ];
}
