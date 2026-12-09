import { chatMessages, parsePayload } from "./format";

const KEY = "uncoil.playground.replay";
const MAX_CHARS = 100_000;
const MODEL_NAME = /^[A-Za-z0-9._:/-]{1,80}$/;

export type Replay = { text: string; model?: string; step?: string };

/**
 * Turns a recorded model call into something the Playground can run again: the messages
 * as a plain transcript (the Playground sends one user message) and the model it used.
 * Returns null when the step recorded no input.
 */
export function replayFromStep(step: { input?: string; modelId?: string; name?: string }): Replay | null {
  const parsed = parsePayload(step.input);
  const messages = chatMessages(parsed);
  const text = (messages ? messages.map((message) => `${message.role}: ${message.content}`).join("\n\n") : typeof parsed === "string" ? parsed : parsed && typeof parsed === "object" ? JSON.stringify(parsed, null, 2) : "").trim();
  if (!text) return null;
  const model = step.modelId && MODEL_NAME.test(step.modelId) ? step.modelId : undefined;
  return { text: text.slice(0, MAX_CHARS), model, step: step.name };
}

/** Hands a replay to the Playground page in this tab; nothing is kept after it is read. */
export function stashReplay(replay: Replay, storage: Pick<Storage, "setItem"> = sessionStorage) {
  storage.setItem(KEY, JSON.stringify(replay));
}

export function takeReplay(storage: Pick<Storage, "getItem" | "removeItem"> = sessionStorage): Replay | null {
  let raw: string | null = null;
  try { raw = storage.getItem(KEY); storage.removeItem(KEY); } catch { return null; }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Replay>;
    if (typeof value.text !== "string" || !value.text) return null;
    return { text: value.text, model: typeof value.model === "string" && MODEL_NAME.test(value.model) ? value.model : undefined, step: typeof value.step === "string" ? value.step : undefined };
  } catch { return null; }
}

export const playgroundReplayHref = (projectId: string) => `/dashboard/${encodeURIComponent(projectId)}/playground?replay=1`;
