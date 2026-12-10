/**
 * What a workspace member's role lets them do inside a project they can open.
 * Viewer: read only. Annotator: read, plus notes, labels and the review queue.
 * Owner, admin and member ("Developer") may change the project.
 * The project's creator keeps full rights whatever their workspace role says.
 */
export function orgRoleOf(identity: unknown) {
  const id = identity as { orgRole?: unknown; org_role?: unknown };
  const role = id.orgRole ?? id.org_role;
  return typeof role === "string" ? role.replace(/^org:/, "") : undefined;
}

type ProjectOwner = { clerkUserId?: string };

/** Notes, labels and review-queue work. Everyone but viewers. */
export function roleCanAnnotate(project: ProjectOwner, identity: { subject: string }) {
  if (project.clerkUserId === identity.subject) return true;
  return orgRoleOf(identity) !== "viewer";
}

/** Changing, sharing or resolving anything else. Everyone but viewers and annotators. */
export function roleCanChange(project: ProjectOwner, identity: { subject: string }) {
  if (project.clerkUserId === identity.subject) return true;
  const role = orgRoleOf(identity);
  return role !== "viewer" && role !== "annotator";
}
