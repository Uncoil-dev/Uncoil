"use client";

import { useCallback, useEffect, useRef } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";

/**
 * Follows the project's activity mark so a live poll can slow down when nothing arrives.
 * `mark` is undefined for the demo project and until the first value loads. `changedAt()` is when data
 * last reached the project (the mark's own time, 0 when none has), and `takeFresh()` is true once after a move so the poll can refetch at once.
 */
export function useActivityPoll(projectId: string) {
  const mark = useQuery(api.projectActivity.lastActivity, projectId !== DEMO_PROJECT_ID ? { projectId } : "skip");
  const seen = useRef<{ mark: number | null | undefined; fresh: boolean }>({ mark: undefined, fresh: false });
  useEffect(() => {
    const before = seen.current;
    if (before.mark === mark) return;
    seen.current = { mark, fresh: before.mark !== undefined && mark !== undefined };
  }, [mark]);
  // Stable functions, so they can sit in an effect's dependency list without restarting it.
  const changedAt = useCallback(() => (typeof seen.current.mark === "number" ? seen.current.mark : 0), []);
  const takeFresh = useCallback(() => { const fresh = seen.current.fresh; seen.current.fresh = false; return fresh; }, []);
  return { mark, changedAt, takeFresh };
}
