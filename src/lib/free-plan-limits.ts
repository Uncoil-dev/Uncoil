/** Kept in its own file so Convex can import it without pulling in the pricing page modules. */
export const FREE_MAX_PROJECTS = 2;

/** Projects one account may own on each plan. The plan's spans are shared by all of them. */
export const MAX_PROJECTS: Record<string, number | null> = { free: FREE_MAX_PROJECTS, pro: 3, team: 10, enterprise: null, "self-hosted": null };

export function maxProjects(tier: string | undefined): number | null {
  const plan = tier ?? "free";
  // Enterprise and self-hosted copies are stored as null (no limit), so only an unknown plan falls back to the Free limit.
  return Object.hasOwn(MAX_PROJECTS, plan) ? MAX_PROJECTS[plan] : FREE_MAX_PROJECTS;
}

export function projectLimitMessage(tier: string | undefined, limit: number): string {
  const plan = (tier ?? "free") === "free" ? "The Free plan" : `Your ${tier![0].toUpperCase()}${tier!.slice(1)} plan`;
  return `${plan} includes up to ${limit} projects. Upgrade your plan or delete a project you no longer use.`;
}

/** For someone whose project would go on the plan of the workspace's owner. */
export function workspaceProjectLimitMessage(tier: string, limit: number): string {
  return `This workspace is on its owner's ${tier[0].toUpperCase()}${tier.slice(1)} plan, which includes up to ${limit} projects, and all are used. Delete one you no longer use, or ask the owner to upgrade.`;
}
