import { createHash } from "node:crypto";

/** Names of the copies kept in Redis that hold a run's or a project's text, shared by the routes that write them and the deletion that clears them. */
export const STATS_DAYS = [1, 7, 30, 90];
export const statsKey = (projectId: string, days: number) => `analytics:stats:${projectId}:${days}`;
export const spansKey = (projectId: string, runId: string) => `analytics:spans:${projectId}:${runId}`;

// Raise when RUN_CAUSE_SYSTEM changes, so answers from an older prompt are not shown.
export const RUN_CAUSE_VERSION = 1;
export const shortHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
export const runCauseKey = (projectId: string, runId: string, stepId: string) => `uncoil:run-cause:v${RUN_CAUSE_VERSION}:${projectId}:${shortHash([runId, stepId])}`;
