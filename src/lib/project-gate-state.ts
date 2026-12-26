export type GateAuth = "loading" | "authenticated" | "unauthenticated" | "error";
export type ProjectGateMemory = { projectId: string; identity: string } | null;
export type ProjectGateRoute = { status: "ready" | "unauthenticated" | "no_projects" | "not_found"; projectId: string | null; workspaceId?: string } | undefined;

/** This claim only scopes retained UI; Convex still verifies access before anything is remembered. */
export function initialIdentity(token?: string | null): string | null {
  if (!token) return null;
  try {
    const claim = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: unknown; orgId?: string; org_id?: string };
    return typeof claim.sub === "string" ? `${claim.sub}:${claim.orgId ?? claim.org_id ?? ""}` : null;
  } catch { return null; }
}

export function projectGateState(previous: ProjectGateMemory, input: { projectId: string; identity: string | null; auth: GateAuth; route: ProjectGateRoute }) {
  const { projectId, identity, auth, route } = input;
  if (!identity || auth === "error" || auth === "unauthenticated" || route && (route.status !== "ready" || route.projectId !== projectId)) return { memory: null, show: false };
  if (auth === "authenticated" && route?.status === "ready" && route.projectId === projectId) {
    const memory = previous?.projectId === projectId && previous.identity === identity ? previous : { projectId, identity };
    return { memory, show: true };
  }
  const matching = previous?.projectId === projectId && previous.identity === identity;
  return { memory: matching ? previous : null, show: Boolean(matching && (auth === "loading" || auth === "authenticated" && route === undefined)) };
}

/**
 * Whether the remembered "last project" should be dropped after a route check that did not find access.
 * A missing project only invalidates the memory when it is that project; opening a stale link must not
 * wipe a different, still valid project. With no projects at all, nothing remembered can be valid.
 */
export function shouldForgetLastProject(stored: string | null, projectId: string, status: "no_projects" | "not_found") {
  if (stored === null) return false;
  return status === "no_projects" || stored === projectId;
}

/**
 * The project the dashboard home opens: the remembered one when the account still has it, else the first.
 * With no projects it opens nothing and reports whether a remembered id is now stale and should be dropped.
 */
export function resolveHomeProject(projectIds: readonly string[], stored: string | null) {
  if (projectIds.length === 0) return { projectId: null, forgetStored: stored !== null };
  const projectId = stored !== null && projectIds.includes(stored) ? stored : projectIds[0];
  return { projectId, forgetStored: false };
}

/** One stay on a project's pages. `opened` is set once its workspace has been settled, by a switch or because none was needed. */
export type ProjectVisit = { projectId: string; opened: boolean; switching: boolean };

/**
 * What to do about a project that belongs to a workspace other than the active one. `workspaceId` is only sent to
 * current members of it. "switch" makes that workspace active, once per visit. If the active workspace changes later,
 * the person or another tab did that, so the page asks first instead of switching back and forth.
 */
export function workspaceStep(route: ProjectGateRoute, projectId: string, visit: ProjectVisit | null): "none" | "wait" | "switch" | "ask" {
  if (!route?.workspaceId) return "none";
  if (visit?.projectId !== projectId) return "switch";
  if (visit.switching) return "wait";
  if (!visit.opened) return "switch";
  return route.status === "ready" ? "none" : "ask";
}

let visit: ProjectVisit | null = null;
const listeners = new Set<() => void>();
/** The current visit. It lives outside React because switching workspace mounts the dashboard again. */
export const projectVisit = {
  read: () => visit,
  set(next: ProjectVisit | null) {
    visit = next;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};
