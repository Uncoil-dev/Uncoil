/**
 * The AI behind every feature that runs on Uncoil's own key, and where it runs. This is the only place that names it.
 * It must match the keys set on the servers. A new `id` (another company or another region) turns the AI off again
 * everywhere until an owner or admin has agreed to the new one.
 */
export const HOSTED_AI = { id: "openai-us", name: "OpenAI", place: "runs in the United States", country: "United States", eu: false as boolean } as const;

/** Search by meaning needs a model that reads every opening message. Off until there is one in the EU; `true` brings it back everywhere. */
export const MEANING_SEARCH_ON = false as boolean;

/** AI on Uncoil's key is off for a project until its owner or an admin turned it on for the AI used today. */
export const hostedAiOn = (project: { hostedAi?: { provider: string } }) => project.hostedAi?.provider === HOSTED_AI.id;

/** One plain line on who gets the text. */
export const HOSTED_AI_LINE = `Once it's on, questions and the run text that answers and AI checks need go to ${HOSTED_AI.name}, which ${HOSTED_AI.place}.`;

/** The same for a project with its own key. With Uncoil's AI on as well, some text still goes there, so the line says which. */
export const ownAiLine = (company: string, on: boolean) => `AI here uses your own key, so the text goes to ${company}, the company you picked. ${on
  ? `Uncoil's AI is on too: text for Ask AI on a run goes to ${HOSTED_AI.name}, which ${HOSTED_AI.place}, and so does all other text while your key can't be read.`
  : "Ask AI on a run doesn't work with your own key yet. It needs Uncoil's AI, which is off."}`;

export const AI_OFF_MESSAGE = "Uncoil's AI is off for this project. An owner or admin can turn it on in Project settings, under LLM Connections, or add your own AI key there.";

/** Ask AI on a run only works on Uncoil's AI, so it doesn't suggest a key of your own. */
export const ASK_AI_OFF_MESSAGE = "Uncoil's AI is off for this project, and typed questions about a run need it. An owner or admin can turn it on in Project settings, under LLM Connections. The suggested questions work without it.";
