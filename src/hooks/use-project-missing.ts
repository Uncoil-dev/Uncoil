"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useParams } from "next/navigation";
import { useConvex } from "convex/react";
import { api } from "convex/_generated/api";

/**
 * True when the address names a project that does not exist or that this person cannot open. Error pages ask, because a
 * project id with missing characters makes the first query of the page throw. Convex's own query hooks throw on a failed
 * query or without a client, so the answer is watched by hand: asking can never break the error page itself.
 */
export function useProjectMissing(): boolean {
  const { projectId } = useParams<{ projectId?: string }>() ?? {};
  const convex = useConvex() as ReturnType<typeof useConvex> | undefined;
  const watch = useMemo(() => (convex && projectId ? convex.watchQuery(api.projects.getProjectRouteState, { projectId }) : null), [convex, projectId]);
  const subscribe = useCallback((changed: () => void) => watch?.onUpdate(changed) ?? (() => {}), [watch]);
  const missing = () => {
    try {
      const route = watch?.localQueryResult();
      return Boolean(route) && (route?.status === "not_found" || route?.status === "no_projects") && !route.workspaceId;
    } catch {
      return false;
    }
  };
  return useSyncExternalStore(subscribe, missing, missing);
}
