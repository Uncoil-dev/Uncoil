type ProjectLike = { _id: unknown; isInternalTest?: boolean; ownerId?: string; clerkUserId?: string };

/**
 * Uncoil's own test projects (flagged by hand in the database) are kept out of admin totals.
 * Returns the projects that count, the ids of the flagged ones, and the owners of those, so users, runs and alerts can be filtered the same way.
 */
export function splitInternalProjects<T extends ProjectLike>(projects: readonly T[]) {
  const internal = projects.filter((project) => project.isInternalTest);
  return {
    counted: projects.filter((project) => !project.isInternalTest),
    internalIds: new Set(internal.map((project) => String(project._id))),
    internalOwners: new Set(internal.map((project) => project.ownerId ?? project.clerkUserId).filter((id): id is string => !!id)),
  };
}
