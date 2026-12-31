import { redactErrorText } from "./redaction.ts";

/** What a failed-run alert says when the failed step sent no error text. */
export const noErrorMessage = (runId: string) => `Run ${runId} encountered an error span.`;

/** The step's own error for the alert and failure email, without keys, passwords and tokens, cut to 500 characters; a generic line when the step sent none. */
export function failedRunMessage(span: { runId?: unknown; errorType?: unknown; errorMessage?: unknown }): string {
  const text = [span.errorType, span.errorMessage].map((part) => (typeof part === "string" ? part.trim() : "")).filter(Boolean).join(": ");
  if (!text) return noErrorMessage(String(span.runId));
  // Cleaned before the cut, because half a secret is harder to recognize.
  const shown = redactErrorText(text);
  return shown.length > 500 ? `${shown.slice(0, 499)}…` : shown;
}
