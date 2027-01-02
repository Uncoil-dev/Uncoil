// Accepts a workspace invitation, makes that workspace active and opens the dashboard.
import { friendlyAuthError } from "./auth-errors";

type Result<T> = { data?: T | null; error?: { message?: string; code?: string } | null };

export const WRONG_ACCOUNT = "This invitation belongs to a different account. Sign out and use the invited email address.";
export const NOT_OPEN = "This invitation is no longer open. It was already accepted, taken back, or older than 7 days. If you accepted it, the workspace is in your dashboard. If not, ask for a new one.";

/** Why an invitation cannot be opened by the person who is signed in, in plain words. */
export function invitationProblem(error: { message?: string; code?: string }): string {
  switch (error.code) {
    case "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION": return WRONG_ACCOUNT;
    case "INVITATION_NOT_FOUND": return NOT_OPEN;
    case "INVITER_IS_NO_LONGER_A_MEMBER_OF_THE_ORGANIZATION": return "The person who invited you has left this workspace. Ask someone else there for a new invitation.";
    case "EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION": return "Confirm your email first, then open this invitation again.";
    default: return friendlyAuthError(error, "We could not open this invitation just now. Try again in a minute.");
  }
}

export type InvitationClient = {
  getInvitation: (args: { query: { id: string } }) => Promise<Result<{ organizationId?: string }>>;
  acceptInvitation: (args: { invitationId: string }) => Promise<Result<unknown>>;
  setActive: (args: { organizationId: string }) => Promise<unknown>;
};

export const WORKSPACE_FULL = "This workspace has no free seats. Ask the person who invited you to make room, then open this invitation again.";

/** Plain words for an invitation error from the auth server. */
export function invitationErrorMessage(raw: string | undefined, fallback: string): string {
  const lower = (raw || "").toLowerCase();
  if (lower.includes("expired")) return "This invitation has expired.";
  if (lower.includes("already")) return "This invitation has already been accepted.";
  if (lower.includes("email") || lower.includes("member")) return WRONG_ACCOUNT;
  return raw || fallback;
}

/**
 * Returns an error message, or null once accepted. On success the new workspace is made active and the
 * dashboard opens, so the person lands in the workspace instead of on the invitation page, which reloads
 * as a fresh, already-used invitation once the session changes.
 */
export async function acceptInvitationAndOpen(client: InvitationClient, invitationId: string, open: (path: string) => void): Promise<string | null> {
  const invitation = await client.getInvitation({ query: { id: invitationId } });
  if (invitation.error) return invitationProblem(invitation.error);
  const result = await client.acceptInvitation({ invitationId });
  if (result.error?.code === "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED") return WORKSPACE_FULL;
  if (result.error) return invitationErrorMessage(result.error.message, "Could not accept invitation.");
  const organizationId = invitation.data?.organizationId;
  if (organizationId) await client.setActive({ organizationId });
  open("/dashboard");
  return null;
}
