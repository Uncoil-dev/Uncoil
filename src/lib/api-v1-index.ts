export type ApiEndpoint = {
  method: "GET" | "POST";
  path: string;
  description: string;
  auth: "api-key";
  query: { name: string; description: string }[];
};

/** Public, key-authenticated endpoints. Each path needs a route.ts under this directory. */
export const V1_ENDPOINTS: readonly ApiEndpoint[] = [
  {
    method: "GET",
    path: "/api/v1/runs",
    description: "List recent runs for the project the API key belongs to, newest first.",
    auth: "api-key",
    query: [
      { name: "status", description: "any (default), failed or succeeded." },
      { name: "limit", description: "Number of runs, 1-20. Default 10." },
      { name: "sinceMinutes", description: "Look-back window in minutes, 1-10080. Default 1440." },
      { name: "agentName", description: "Only runs from this agent name." },
    ],
  },
  {
    method: "GET",
    path: "/api/v1/fixes",
    description: "List fix notes saved for a failure fingerprint, newest first.",
    auth: "api-key",
    query: [{ name: "fingerprint", description: "Required. The failure fingerprint." }],
  },
  {
    method: "POST",
    path: "/api/v1/fixes",
    description: "Save a fix note (up to 500 characters) under a failure fingerprint. JSON body: fingerprint, note, optional runId and release.",
    auth: "api-key",
    query: [],
  },
];
