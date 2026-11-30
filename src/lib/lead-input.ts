/** Maximum length of each contact and newsletter form field, after trimming. */
export const LEAD_FIELD_LIMITS: Record<string, number> = { name: 120, email: 200, company: 160, intent: 80, role: 120, useCase: 500, stack: 300, message: 4000, preferredTime: 120, sourcePath: 300, campaign: 160 };

const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "");
// "useCase" -> "Use case", so the message names the field the way the form does.
const label = (key: string) => key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`).replace(/^./, (first) => first.toUpperCase());

// Exactly one @, text before it, and a domain with a dot that has text on both sides; no spaces.
// Plain string checks instead of a regex keep the cost linear on long hostile input.
export const looksLikeEmail = (email: string) => {
  const parts = email.split("@");
  if (parts.length !== 2 || /\s/.test(email)) return false;
  const [local, domain] = parts;
  const dot = domain.lastIndexOf(".");
  return local.length > 0 && dot > 0 && dot < domain.length - 1;
};

/** Explains what is wrong with a lead submission, or returns null when it can be stored. */
export function leadInputError(body: Record<string, unknown>): string | null {
  if (Object.entries(body).some(([key, value]) => key !== "website" && key !== "marketingConsent" && typeof value !== "string")) return "Invalid request";
  const tooLong = Object.entries(LEAD_FIELD_LIMITS).find(([key, max]) => clean(body[key]).length > max);
  if (tooLong) return `${label(tooLong[0])} is too long (${tooLong[1]} characters max)`;
  if (!looksLikeEmail(clean(body.email))) return "Enter a valid email address";
  // A contact request (the default intent) needs a message; other intents such as newsletter sign-ups carry none.
  const intent = clean(body.intent);
  if ((!intent || intent === "contact") && !clean(body.message)) return "Add a message";
  return null;
}

const GENERIC_LEAD_ERROR = "We couldn’t send that. Please try again.";

/** Picks the message to show after a failed submission: the server's reason for a rejected or throttled request, otherwise a generic retry prompt. */
export function leadSubmitErrorMessage(status: number, payload: unknown): string {
  if (status !== 422 && status !== 429) return GENERIC_LEAD_ERROR;
  const error = payload && typeof payload === "object" ? (payload as { error?: unknown }).error : undefined;
  return typeof error === "string" && error.trim() && error !== "Invalid request" ? error : GENERIC_LEAD_ERROR;
}
