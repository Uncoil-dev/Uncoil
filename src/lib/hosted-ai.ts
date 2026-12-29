import { isSelfHosted } from "./self-hosted.ts";

/**
 * The AI behind every feature that runs on Uncoil's own key, and where it runs. This and the model in hosted-keys.ts are the only places that name it.
 * `host` is the only address that gets text on that key: hosted-keys.ts hands out no key for any other. A new `id`
 * (another company or another region) turns the AI off again everywhere until an owner or admin has agreed to the new one.
 */
export const HOSTED_AI = { id: "mistral-eu", name: "Mistral", place: "runs in the EU", country: "European Union", eu: true as boolean, host: "api.eu.mistral.ai" as string } as const;

/** What this AI does with the text. */
export const HOSTED_AI_KEEPS = "Mistral doesn't train on it. It can keep it for up to 30 days to check for abuse.";

/** Search by meaning needs a model that reads every opening message. Off until there is one in the EU; `true` brings it back everywhere. */
export const MEANING_SEARCH_ON = false as boolean;

/**
 * AI on Uncoil's key is off for a project until its owner or an admin turned it on for the AI used today.
 * A self-hosted copy runs on its owner's own key, so there is nobody to ask.
 */
export const hostedAiOn = (project: { hostedAi?: { provider: string } }) => isSelfHosted() || project.hostedAi?.provider === HOSTED_AI.id;

/** The question asked before the switch goes on: who answers, where, and what is sent. HOSTED_AI_KEEPS is shown with it. */
export const HOSTED_AI_ASK = `Answers come from ${HOSTED_AI.name}, which ${HOSTED_AI.place}. Only the text an answer needs is sent: your question, a run's steps, or the names of your projects, alerts and views.`;

/** Shown instead of the switch while nothing on Uncoil's key gets an answer. */
export const AI_NOT_ANSWERING = "Uncoil's AI isn't available right now. AI works here with your own key.";

/** The same for AI judges, which a coding agent can also grade. Both ways are set up on the page it links to. */
export const JUDGES_NOT_ANSWERING = "AI judges can't run on Uncoil's AI right now. They work with your own AI key, or your coding agent can grade.";

/** One plain line on who gets the text. */
export const HOSTED_AI_LINE = `Once it's on, the text an AI feature needs goes to ${HOSTED_AI.name}, which ${HOSTED_AI.place}. That can be a question, a prompt, a run with its steps and answer, or the names of your projects, alerts and views. ${HOSTED_AI_KEEPS}`;

/** Shown with the "looks wrong" check, which sends more than the others. */
export const WHOLE_RUN_LINE = `This check reads the whole run: the question, your agent's instructions, every tool step with what it returned, and the answer. That text goes to the AI that grades it: the company behind your own key, or ${HOSTED_AI.name} after an owner or admin turned Uncoil's AI on for this project.`;

/** The same for a project with its own key. That text never goes to Uncoil's AI, also when the key can't be read. */
export const ownAiLine = (company: string) => `AI here uses your own key: the text goes to ${company}, the company you picked.`;

export const AI_OFF_MESSAGE = "Uncoil's AI is off for this project. An owner or admin can turn it on in Project settings, under AI and model keys, or add your own AI key there.";

/** For a call that was planned before the project got its own connection. */
export const AI_OWN_CONNECTION_MESSAGE = "This project now has its own AI connection, so nothing more was sent to Uncoil's AI. Try again to use your own.";

/** For questions about a run, where the suggested ones have an answer that needs no AI. */
export const ASK_AI_OFF_MESSAGE = `${AI_OFF_MESSAGE} The suggested questions work without it.`;
