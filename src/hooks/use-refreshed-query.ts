"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConvex, useConvexAuth, useQueries } from "convex/react";
import { getFunctionName, makeFunctionReference, type FunctionArgs, type FunctionReference, type FunctionReturnType } from "convex/server";
import { api } from "convex/_generated/api";
import { useRefreshOnMark } from "@/hooks/use-live-refresh";
import { latestMark } from "@/lib/poll-while-visible";

type Loaded<T> = { key: string; value?: T; error?: unknown };

/**
 * Reads a summary query once, then again at most about once a minute while new data reaches the given
 * projects. Use it instead of `useQuery` for queries that add up many runs, which do not need to be live.
 *
 * `watch` is any small value that should reload the summary at once when it changes (undefined while loading). The returned `refresh`
 * does the same after the viewer changes something themselves. Returns undefined until the first answer.
 */
export function useRefreshedQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip",
  projectIds: string[],
  watch?: unknown,
): { data: FunctionReturnType<Query> | undefined; refresh: () => void } {
  const convex = useConvex();
  const { isAuthenticated } = useConvexAuth();
  const [loaded, setLoaded] = useState<Loaded<FunctionReturnType<Query>> | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  const active = isAuthenticated && args !== "skip";
  const key = args === "skip" ? null : JSON.stringify(args);
  const name = getFunctionName(query);
  const watched = watch === undefined ? undefined : JSON.stringify(watch);
  const seen = useRef(watched);

  const ids = active ? projectIds.join() : "";
  const marks = useQueries(useMemo(() => Object.fromEntries(
    ids.split(",").filter(Boolean).map((projectId) => [projectId, { query: api.projectActivity.lastActivity, args: { projectId } }]),
  ), [ids]));
  useRefreshOnMark(latestMark(Object.values(marks)), active, refresh);

  // A watched value that is only now arriving is not a change: the first read is already on its way.
  useEffect(() => {
    if (watched === undefined) return;
    if (seen.current !== undefined && seen.current !== watched) refresh();
    seen.current = watched;
  }, [watched, refresh]);

  useEffect(() => {
    if (!active || key === null) return;
    let cancelled = false;
    // Looked up by name because `api.x.y` is a new object on every render.
    convex.query(makeFunctionReference<"query">(name), JSON.parse(key)).then(
      (value) => { if (!cancelled) setLoaded({ key, value }); },
      // A failed refresh keeps the last answer on screen; only a failed first read is an error.
      (error) => { if (!cancelled) setLoaded((last) => (last?.key === key && !last.error ? last : { key, error })); },
    );
    return () => { cancelled = true; };
  }, [convex, active, name, key, tick]);

  const current = loaded && loaded.key === key ? loaded : null;
  if (current?.error) throw current.error;
  return { data: current?.value, refresh };
}
