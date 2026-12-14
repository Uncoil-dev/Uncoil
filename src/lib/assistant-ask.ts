/** Window event that opens the dashboard Assistant and, with a question, sends it. */
export const ASK_EVENT = "uncoil:assistant-ask";

/** Opens the Assistant from anywhere on a dashboard page, optionally asking a question straight away. */
export function askAssistant(question?: string) {
  window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: { question } }));
}
