/**
 * The AI behind every feature that runs on Uncoil's own key, and where it runs. This is the only place that names it.
 * `host` is the only address that gets text on that key: hosted-keys.ts hands out no key for any other. A new `id`
 * (another company or another region) turns the AI off again everywhere until an owner or admin has agreed to the new one.
 */
export const HOSTED_AI = { id: "openai-us", name: "OpenAI", place: "runs in the United States", country: "United States", eu: false as boolean, host: "api.openai.com" as string } as const;

/** Search by meaning needs a model that reads every opening message. Off until there is one in the EU; `true` brings it back everywhere. */
// Before turning this on: "Delete one person's data" does not clear the search codes kept in Redis for 30 days (textKey).
export const MEANING_SEARCH_ON = false as boolean;

/** AI on Uncoil's key is off for a project until its owner or an admin turned it on for the AI used today. */
export const hostedAiOn = (project: { hostedAi?: { provider: string } }) => project.hostedAi?.provider === HOSTED_AI.id;

/** One plain line on who gets the text. */
export const HOSTED_AI_LINE = `Once it's on, the text an AI feature needs goes to ${HOSTED_AI.name}, which ${HOSTED_AI.place}. That can be a question, a prompt, parts of a run, or the names of your projects, alerts and views.`;

/** The same for a project with its own key. That text never goes to Uncoil's AI, also when the key can't be read. */
export const ownAiLine = (company: string) => `AI here uses your own key: the text goes to ${company}, the company you picked.`;

export const AI_OFF_MESSAGE = "Uncoil's AI is off for this project. An owner or admin can turn it on in Project settings, under LLM Connections, or add your own AI key there.";

/** For a call that was planned before the project got its own connection. */
export const AI_OWN_CONNECTION_MESSAGE = "This project now has its own AI connection, so nothing more was sent to Uncoil's AI. Try again to use your own.";

/** For questions about a run, where the suggested ones have an answer that needs no AI. */
export const ASK_AI_OFF_MESSAGE = `${AI_OFF_MESSAGE} The suggested questions work without it.`;
