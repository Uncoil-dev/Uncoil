/**
 * Organization claims for the Convex token. The active organization on a session
 * outlives a membership: removing a teammate does not touch their other sessions.
 * The organization id is therefore only emitted while the user is still a member.
 */
export function orgClaims(
  organizationId: string | null | undefined,
  membership: { role?: unknown } | null | undefined,
): { org_id?: string; org_role?: string } {
  if (!organizationId || !membership) return {};
  return {
    org_id: organizationId,
    org_role: typeof membership.role === "string" ? membership.role : undefined,
  };
}
