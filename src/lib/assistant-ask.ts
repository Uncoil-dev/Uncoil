import type { OpenRun } from "./open-run";

/** Window event that opens the dashboard Assistant and, with a question, sends it. */
export const ASK_EVENT = "uncoil:assistant-ask";

export type AskDetail = { question?: string; run?: OpenRun };

/** Opens the Assistant from anywhere on a dashboard page, optionally about a run and with a question asked straight away. */
export function askAssistant(question?: string, run?: OpenRun) {
  window.dispatchEvent(new CustomEvent<AskDetail>(ASK_EVENT, { detail: { question, run } }));
}
