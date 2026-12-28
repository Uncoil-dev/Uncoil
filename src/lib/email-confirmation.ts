import { friendlyAuthError } from "./auth-errors";

/** How long the check-email page keeps asking by itself: as long as the link in the email works. */
export const EMAIL_CHECK_LIMIT_MS = 60 * 60 * 1000;

/** Often while the person is likely reading the email, then rarely, because each check costs backend calls. */
export const emailCheckDelay = (waitedMs: number) => (waitedMs < 3 * 60 * 1000 ? 4_000 : 20_000);

type SessionAnswer = { data?: { user: { emailVerified?: boolean } } | null; error?: unknown };

export type EmailConfirmation = { state: "confirmed" | "waiting" | "signed-out" } | { state: "unreachable"; message: string };

/**
 * Whether the signed-in person's own email is confirmed. No answer from the server is reported as
 * that, never as "not confirmed". The session decides whose email it is, so this can't be asked about another address.
 */
export async function readEmailConfirmation(getSession: () => Promise<SessionAnswer>): Promise<EmailConfirmation> {
  const answer = await getSession().catch((error: unknown): SessionAnswer => ({ error: error ?? true }));
  if (answer.error) return { state: "unreachable", message: friendlyAuthError(answer.error) };
  if (!answer.data) return { state: "signed-out" };
  return { state: answer.data.user.emailVerified ? "confirmed" : "waiting" };
}
