"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { useQueries } from "convex/react";
import { api } from "convex/_generated/api";

/**
 * True when the address names a project that does not exist or that this person cannot open. Error pages ask, because a
 * project id with missing characters makes the first query of the page throw. `useQueries` hands back an error instead of
 * throwing it, so asking can never break the error page itself.
 */
export function useProjectMissing(): boolean {
  const { projectId } = useParams<{ projectId?: string }>() ?? {};
  const queries = useMemo((): Parameters<typeof useQueries>[0] => (projectId ? { route: { query: api.projects.getProjectRouteState, args: { projectId } } } : {}), [projectId]);
  const { route } = useQueries(queries);
  if (!route || route instanceof Error) return false;
  return (route.status === "not_found" || route.status === "no_projects") && !route.workspaceId;
}
