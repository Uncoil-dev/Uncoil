type Step = { traceName?: string; toolName?: string; modelId?: string; input?: string; output?: string };

/** The step names a finished phone call is stored with, see `callToOtlp`. */
export const AGENT_REPLY = "agent reply";
export const CALLER = "caller";
const PREVIEW = 280;

export type SpokenLine = { who: "Caller" | "Agent"; text: string };

/** What was said in one step of a phone call, so a list of steps reads as the conversation. Empty for every other step. */
export function spokenLines(step: Step): SpokenLine[] {
  if (step.toolName || step.modelId || (step.traceName !== AGENT_REPLY && step.traceName !== CALLER)) return [];
  const lines: SpokenLine[] = [{ who: "Caller", text: step.input ?? "" }, { who: "Agent", text: step.output ?? "" }];
  return lines.flatMap(({ who, text }) => {
    const words = text.slice(0, PREVIEW * 2).replace(/\s+/g, " ").trim();
    return words ? [{ who, text: words.length > PREVIEW || text.length > PREVIEW * 2 ? `${words.slice(0, PREVIEW)}…` : words }] : [];
  });
}
