/** Plain-language messages for the error codes Better Auth sends back from sign-in and sign-up. */
const BY_CODE: Record<string, string> = {
  USER_ALREADY_EXISTS: "There is already an account with this email. Sign in instead, or reset your password.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "There is already an account with this email. Sign in instead, or reset your password.",
  INVALID_EMAIL_OR_PASSWORD: "That email and password do not match. Check both, or reset your password.",
  INVALID_EMAIL: "That email address does not look right. Check it and try again.",
  INVALID_PASSWORD: "That password does not match. Try again, or reset your password.",
  PASSWORD_TOO_SHORT: "Use at least 10 characters for your password.",
  PASSWORD_TOO_LONG: "Use 128 characters or fewer for your password.",
  EMAIL_NOT_VERIFIED: "Confirm your email first. Open the link we sent when you signed up.",
  EMAIL_ALREADY_VERIFIED: "Your email is already confirmed. Sign in to carry on.",
  MISSING_RESPONSE: "The bot check could not run. Turn off your ad blocker for this page and reload it, or continue with GitHub or Google.",
  VERIFICATION_FAILED: "The bot check did not go through. Try again, or continue with GitHub or Google.",
  FAILED_TO_CREATE_USER: "We could not create your account just now. Try again in a minute.",
  FAILED_TO_CREATE_SESSION: "We could not sign you in just now. Try again in a minute.",
};

export const GENERIC_AUTH_ERROR = "Something went wrong on our side. Try again in a minute.";
const OFFLINE = "We could not reach Uncoil. Check your connection and try again.";
const TOO_MANY = "Too many tries. Wait a minute, then try again.";

/** True for messages meant for developers: Convex request traces, stack lines, raw codes or JSON, and notices from the hosting provider. */
export function isRawServerMessage(message: string): boolean {
  return /\[CONVEX|Request ID|Server Error|Uncaught|ConvexError|\n\s+at |^[A-Z0-9_]+$|^\s*[{[]|plan limits/.test(message);
}

/** Turns a Better Auth error (or a thrown error) into one sentence a person can act on. */
export function friendlyAuthError(error: unknown, fallback = GENERIC_AUTH_ERROR): string {
  if (!error || typeof error !== "object") return fallback;
  const { code, status, message } = error as { code?: unknown; status?: unknown; message?: unknown };
  if (typeof code === "string" && BY_CODE[code]) return BY_CODE[code];
  if (status === 429) return TOO_MANY;
  const text = typeof message === "string" ? message.trim() : "";
  if (/failed to fetch|networkerror|load failed/i.test(text)) return OFFLINE;
  return text && !isRawServerMessage(text) ? text : fallback;
}
