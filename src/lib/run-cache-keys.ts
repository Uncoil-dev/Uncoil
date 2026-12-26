/** Names of the copies kept in Redis that hold a run's or a project's text, shared by the routes that write them and the deletion that clears them. */
export const STATS_DAYS = [1, 7, 30, 90];
export const statsKey = (projectId: string, days: number) => `analytics:stats:${projectId}:${days}`;
export const spansKey = (projectId: string, runId: string) => `analytics:spans:${projectId}:${runId}`;
