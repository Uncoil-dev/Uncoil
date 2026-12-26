"use client";

import { useMemo } from "react";
import { useQueries } from "convex/react";
import { api } from "convex/_generated/api";
import { useCachedJson } from "@/hooks/use-cached-json";
import { useRefreshOnMark } from "@/hooks/use-live-refresh";
import { latestMark } from "@/lib/poll-while-visible";
import type { OverviewRange, ProjectsOverview } from "@/lib/projects-overview";

const isOverview = (body: unknown) => Array.isArray((body as ProjectsOverview | null)?.projects);

/** The numbers of every project, asked again when one of them gets new runs. The page and the sidebar menu share one request. */
export function useProjectsOverview(projectIds: string[], range: OverviewRange | null, active = true) {
  const on = active && projectIds.length > 0;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const params = new URLSearchParams({ ...(range && { range }), tz: timeZone });
  const answer = useCachedJson<ProjectsOverview>(on ? `/api/projects/overview?${params}` : null, { validate: isOverview });
  const ids = on ? projectIds.join() : "";
  const marks = useQueries(useMemo(() => Object.fromEntries(
    ids.split(",").filter(Boolean).map((projectId) => [projectId, { query: api.projectActivity.lastActivity, args: { projectId } }]),
  ), [ids]));
  useRefreshOnMark(latestMark(Object.values(marks)), on, answer.revalidate);
  return answer;
}
