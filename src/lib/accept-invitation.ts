// Accepts a workspace invitation, makes that workspace active and opens the dashboard.
type Result<T> = { data?: T | null; error?: { message?: string } | null };

export type InvitationClient = {
  getInvitation: (args: { query: { id: string } }) => Promise<Result<{ organizationId?: string }>>;
  acceptInvitation: (args: { invitationId: string }) => Promise<Result<unknown>>;
  setActive: (args: { organizationId: string }) => Promise<unknown>;
};

/** Plain words for an invitation error from the auth server. */
export function invitationErrorMessage(raw: string | undefined, fallback: string): string {
  const lower = (raw || "").toLowerCase();
  if (lower.includes("expired")) return "This invitation has expired.";
  if (lower.includes("already")) return "This invitation has already been accepted.";
  if (lower.includes("email") || lower.includes("member")) return "This invitation belongs to a different account. Sign out and use the invited email address.";
  return raw || fallback;
}

/**
 * Returns an error message, or null once accepted. On success the new workspace is made active and the
 * dashboard opens, so the person lands in the workspace instead of on the invitation page, which reloads
 * as a fresh, already-used invitation once the session changes.
 */
export async function acceptInvitationAndOpen(client: InvitationClient, invitationId: string, open: (path: string) => void): Promise<string | null> {
  const invitation = await client.getInvitation({ query: { id: invitationId } });
  if (invitation.error) {
    const raw = invitation.error.message || "";
    return raw.toLowerCase().includes("expired") ? "This invitation has expired." : "This invitation is missing or no longer available.";
  }
  const result = await client.acceptInvitation({ invitationId });
  if (result.error) return invitationErrorMessage(result.error.message, "Could not accept invitation.");
  const organizationId = invitation.data?.organizationId;
  if (organizationId) await client.setActive({ organizationId });
  open("/dashboard");
  return null;
}
