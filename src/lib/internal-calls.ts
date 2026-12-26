import { INTERNAL_PROMPT_PATTERN } from "./trace-list-sql.ts";

const PROMPT = new RegExp(INTERNAL_PROMPT_PATTERN, "i");

type StepLike = { input?: string; metadata?: string };

/**
 * A side call the app makes next to the real work, such as writing a chat title. It is marked `internal: true`
 * in the step's metadata, or its prompt asks for a title or a summary of the chat. Same rule as the trace list SQL.
 */
export function isInternalCall(span: StepLike) {
  if (span.metadata) {
    try {
      if ((JSON.parse(span.metadata) as { internal?: unknown }).internal === true) return true;
    } catch { /* metadata that is not JSON carries no flag */ }
  }
  return PROMPT.test((span.input ?? "").slice(0, 400));
}

/** What the user asked: the root step's input, else the first step that is not a side call, else the first with any input. */
export function userInput(spans: ReadonlyArray<StepLike & { parentSpanId?: string }> | null) {
  const has = (span: StepLike) => Boolean(span.input?.trim());
  const root = spans?.find((span) => !span.parentSpanId && has(span));
  return (root ?? spans?.find((span) => has(span) && !isInternalCall(span)) ?? spans?.find(has))?.input?.trim() ?? "";
}
