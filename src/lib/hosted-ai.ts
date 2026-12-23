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

/** The same for a project with its own key. */
export const ownAiLine = (company: string) => `AI here uses your own key: the text goes to ${company}, the company you picked.`;

export const AI_OFF_MESSAGE = "Uncoil's AI is off for this project. An owner or admin can turn it on in Project settings, under LLM Connections, or add your own AI key there.";
