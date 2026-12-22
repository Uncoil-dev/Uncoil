/** What counts as an answer from the AI service on Uncoil's own key, and what a customer reads when none came. Pure, so the web server and Convex share it. */

/** The customer did nothing wrong and is not out of checks, so no other reason is hinted at. */
export const AI_DOWN_MESSAGE = "Uncoil's AI isn't answering right now. That's a problem on our side, not your limit.";

/** Statuses about the request itself, such as a prompt that is too long or a model that does not exist. */
const ABOUT_THE_REQUEST = new Set([400, 404, 413, 422]);

/** The message for a failed call on Uncoil's key. What the service says about Uncoil's own account never reaches the customer. */
export function hostedAiError(status?: number, serviceMessage?: string) {
  const aboutUs = !serviceMessage || /quota|billing|credit|api key|payment|organi[sz]ation/i.test(serviceMessage);
  return status !== undefined && ABOUT_THE_REQUEST.has(status) && !aboutUs ? serviceMessage : AI_DOWN_MESSAGE;
}

type ChatReply = { response: { ok: boolean; status: number }; data: { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } } };
const content = ({ data }: ChatReply) => data?.choices?.[0]?.message?.content ?? "";

/** Whether a chat request came back with any text. */
export function hasText(reply: ChatReply) {
  return reply.response.ok && content(reply).trim().length > 0;
}

/** Whether a judge's reply holds a verdict that can be read: a score, or passed or not. */
export function hasVerdict(reply: ChatReply, scoreOnly = false) {
  if (!reply.response.ok) return false;
  try {
    const grade = JSON.parse(content(reply)) as { score?: unknown; passed?: unknown } | null;
    return Boolean(grade) && ((grade!.score !== null && grade!.score !== undefined && Number.isFinite(Number(grade!.score))) || (!scoreOnly && typeof grade!.passed === "boolean"));
  } catch {
    return false;
  }
}

/** For a call that may throw (a timeout, no connection): no reply on Uncoil's key, while errors of a project's own connection (`own`) stay as they are. */
export const noReply = (own: unknown) => (error: unknown) => {
  if (own) throw error;
  return null;
};

/** What to tell the customer when a call on Uncoil's key brought no text, or null when it did. */
export function hostedProblem(reply: ChatReply | null) {
  return reply && hasText(reply) ? null : hostedAiError(reply?.response.status, reply?.data?.error?.message);
}
