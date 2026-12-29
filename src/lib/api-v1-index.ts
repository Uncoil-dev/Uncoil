export type ApiEndpoint = {
  method: "GET" | "GET, POST";
  path: string;
  description: string;
  auth: "api-key" | "none";
  query: { name: string; description: string }[];
};

/** Public endpoints under /api/v1, other than this index. Each path needs a route.ts; {param} maps to a [param] folder. */
export const V1_ENDPOINTS: readonly ApiEndpoint[] = [
  {
    method: "GET",
    path: "/api/v1/runs",
    description: "List recent runs for the project the API key belongs to, newest first.",
    auth: "api-key",
    query: [
      { name: "status", description: "any (default), failed (any step failed) or succeeded (no step failed)." },
      { name: "outcome", description: "any (default) or failed: only runs that ended failed, without runs that recovered or are still running." },
      { name: "limit", description: "Number of runs, 1-20. Default 10." },
      { name: "sinceMinutes", description: "Look-back window in minutes, 1-10080. Default 1440." },
      { name: "agentName", description: "Only runs from this agent name." },
      { name: "minCostUsd", description: "Only runs that cost at least this many US dollars." },
      { name: "minDurationMs", description: "Only runs that took at least this many milliseconds." },
      { name: "model", description: "Only runs that used this model." },
      { name: "cursor", description: "The next_cursor value from the previous page." },
    ],
  },
  {
    method: "GET",
    path: "/api/v1/datasets",
    description: "The rows of one test set, oldest first, with the project's redaction rules applied. Restricted sets cannot be read with a key.",
    auth: "api-key",
    query: [{ name: "name", description: "Required. The test set's name." }, { name: "cursor", description: "The next_cursor value from the previous page." }],
  },
  {
    method: "GET, POST",
    path: "/api/v1/fixes",
    description: "GET lists fix notes saved for a failure fingerprint, newest first. POST saves a note (up to 500 characters) under a fingerprint; JSON body: fingerprint, note, optional runId and release.",
    auth: "api-key",
    query: [{ name: "fingerprint", description: "GET only, required. The failure fingerprint." }],
  },
  {
    method: "GET",
    path: "/api/v1/fixes/check",
    description: "Did a fix work? Runs that failed the same way as a failed run or error group since a fix (or since), against the same stretch before it (the last 30 days when that has under 20 runs), with a status.",
    auth: "api-key",
    query: [{ name: "runId", description: "A failed run (or send group)." }, { name: "group", description: "An error group id; needs since." }, { name: "since", description: "2h, 7d, a date or a release name. Default: the newest fix note." }],
  },
  {
    method: "GET",
    path: "/api/v1/runs/{runId}",
    description: "One run's summary, with the step whose error ended it and any saved fix note (known_fix) when the run failed.",
    auth: "api-key",
    query: [],
  },
  {
    method: "GET",
    path: "/api/v1/runs/{runId}/spans",
    description: "One run's spans, oldest first, with the project's redaction rules applied.",
    auth: "api-key",
    query: [{ name: "limit", description: "Number of spans, 1-500. Default 100." }],
  },
  {
    method: "GET",
    path: "/api/v1/runs/{runId}/cost",
    description: "One run's cost breakdown: per-step shares, cost of repeated calls and input-token growth.",
    auth: "api-key",
    query: [],
  },
  {
    method: "GET",
    path: "/api/v1/projects/me",
    description: "The project the API key belongs to.",
    auth: "api-key",
    query: [],
  },
  {
    method: "GET",
    path: "/api/v1/users/costs",
    description: "Cost, runs and failed runs per end user for a date range, as JSON or CSV.",
    auth: "api-key",
    query: [
      { name: "from", description: "First day, YYYY-MM-DD. Default: first day of last calendar month (UTC)." },
      { name: "to", description: "Last day, YYYY-MM-DD, at most 92 days after from. Default: last day of last calendar month." },
      { name: "format", description: "json (default) or csv." },
    ],
  },
  {
    method: "GET",
    path: "/api/v1/openapi.json",
    description: "OpenAPI 3.1 description of these endpoints.",
    auth: "none",
    query: [],
  },
];
