/** OpenAPI 3.1 description of the public, API-key authenticated /api/v1 endpoints. */

const exampleRun = {
  runId: "run_01example",
  name: "support-agent",
  status: "failed",
  outcome: "failed",
  startedAt: "2026-01-15T09:30:00.000Z",
  durationMs: 4200,
  spanCount: 7,
  totalCostUsd: 0.0132,
  totalTokens: 2410,
  firstError: "Tool search_orders timed out after 10000ms",
};

const exampleFix = {
  id: "fix_01example",
  fingerprint: "tool_error:search_orders:timeout",
  note: "Raised the search_orders timeout to 30s.",
  runId: "run_01example",
  release: "v1.4.2",
  createdAt: "2026-11-30T12:00:00.000Z",
};

const exampleFailure = {
  stepId: "span_01example",
  stepName: "search_orders",
  stepType: "tool",
  stepIndex: 3,
  errorType: "TimeoutError",
  errorMessage: "Tool search_orders timed out after 10000ms",
  parentChain: ["support-agent", "plan"],
};

export const openApiV1 = {
  openapi: "3.1.0",
  info: {
    title: "Uncoil API",
    version: "1.0.0",
    description: "Endpoints for the project an API key belongs to. Runs are read-only; fix notes can be saved.",
  },
  servers: [{ url: "https://www.uncoil.dev" }],
  security: [{ apiKey: [] }],
  paths: {
    "/api/v1/runs": {
      get: {
        operationId: "listRuns",
        summary: "List recent runs",
        description: "Returns the key's own project runs, newest first.",
        parameters: [
          { name: "status", in: "query", description: "failed: any step failed, even when the run recovered or is still running. succeeded: no step failed.", schema: { type: "string", enum: ["any", "failed", "succeeded"], default: "any" } },
          { name: "outcome", in: "query", description: "failed: only runs that ended failed. Runs that got past the error and runs still running are left out.", schema: { type: "string", enum: ["any", "failed"], default: "any" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 20, default: 10 } },
          { name: "sinceMinutes", in: "query", schema: { type: "integer", minimum: 1, maximum: 10080, default: 1440 } },
          { name: "agentName", in: "query", schema: { type: "string", maxLength: 200 } },
          { name: "minCostUsd", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "minDurationMs", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "model", in: "query", schema: { type: "string" } },
          { name: "release", in: "query", description: "Only runs tagged with this release.", schema: { type: "string", maxLength: 200 } },
          { name: "cursor", in: "query", description: "The next_cursor value from the previous page.", schema: { type: "string" } },
        ],
        responses: {
          "200": {
            description: "Runs for the project.",
            content: { "application/json": { schema: { type: "object", properties: { runs: { type: "array", items: { $ref: "#/components/schemas/Run" } }, next_cursor: { type: ["string", "null"] } }, required: ["runs", "next_cursor"] }, example: { runs: [exampleRun], next_cursor: null } } },
          },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/users/costs": {
      get: {
        operationId: "listEndUserCosts",
        summary: "Cost per end user for a date range",
        description: "Sums cost, runs and failed runs per end user (the user on the run's session; null when none) for whole UTC days. Runs older than the project keeps are not counted. truncated means the totals are a lower bound.",
        parameters: [
          { name: "from", in: "query", description: "First day, YYYY-MM-DD. Default: first day of last calendar month.", schema: { type: "string", format: "date" } },
          { name: "to", in: "query", description: "Last day, YYYY-MM-DD, at most 92 days after from. Default: last day of last calendar month.", schema: { type: "string", format: "date" } },
          { name: "format", in: "query", description: "csv returns text/csv with a header row.", schema: { type: "string", enum: ["json", "csv"], default: "json" } },
        ],
        responses: {
          "200": {
            description: "Cost per end user, most expensive first.",
            content: {
              "application/json": {
                schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, truncated: { type: "boolean" }, users: { type: "array", items: { type: "object", properties: { endUserId: { type: ["string", "null"] }, costUsd: { type: "number" }, runs: { type: "integer" }, failedRuns: { type: "integer" } }, required: ["endUserId", "costUsd", "runs", "failedRuns"] } } }, required: ["from", "to", "truncated", "users"] },
                example: { from: "2026-11-01", to: "2026-11-30", truncated: false, users: [{ endUserId: "user_42", costUsd: 1.84, runs: 120, failedRuns: 3 }] },
              },
              "text/csv": { schema: { type: "string" }, example: "endUserId,costUsd,runs,failedRuns\nuser_42,1.84,120,3\n" },
            },
          },
          "401": { $ref: "#/components/responses/Error" },
          "422": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1": {
      get: {
        operationId: "listEndpoints",
        summary: "Index of the public API",
        security: [],
        responses: { "200": { description: "The endpoints and how to authenticate.", content: { "application/json": { schema: { type: "object" } } } } },
      },
    },
    "/api/v1/projects/me": {
      get: {
        operationId: "getKeyProject",
        summary: "The project this API key belongs to",
        responses: {
          "200": {
            description: "The key's project.",
            content: { "application/json": { schema: { type: "object", properties: { project: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } }, required: ["id", "name"] } }, required: ["project"] }, example: { project: { id: "project_01example", name: "Support agent" } } } },
          },
          "401": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/runs/{runId}": {
      get: {
        operationId: "getRun",
        summary: "One run's summary",
        parameters: [{ name: "runId", in: "path", required: true, schema: { type: "string", maxLength: 200 } }],
        responses: {
          "200": { description: "The run.", content: { "application/json": { schema: { type: "object", properties: { run: { $ref: "#/components/schemas/Run" }, failure: { oneOf: [{ $ref: "#/components/schemas/Failure" }, { type: "null" }], description: "The step whose error ended the run. For a run that recovered, its first failing step; null when no step failed." }, known_fix: { type: ["object", "null"], description: "The newest fix note saved for the same failure in this project; null when there is none.", properties: { note: { type: "string" }, runId: { type: ["string", "null"] }, createdAt: { type: "string" } } } }, required: ["run", "failure", "known_fix"] }, example: { run: exampleRun, failure: exampleFailure, known_fix: null } } } },
          "401": { $ref: "#/components/responses/Error" },
          "404": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/runs/{runId}/spans": {
      get: {
        operationId: "listRunSpans",
        summary: "One run's spans, oldest first, with the project's redaction rules applied",
        parameters: [
          { name: "runId", in: "path", required: true, schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500, default: 100 } },
        ],
        responses: {
          "200": {
            description: "The run's spans.",
            content: { "application/json": { schema: { type: "object", properties: { runId: { type: "string" }, total: { type: "integer" }, spans: { type: "array", items: { type: "object" } } }, required: ["runId", "total", "spans"] }, example: { runId: "run_01example", total: 1, spans: [{ spanId: "span_01example", name: "search_orders" }] } } },
          },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
          "404": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/datasets": {
      get: {
        operationId: "readDataset",
        summary: "The rows of one test set",
        description: "Returns one page of a test set in the key's own project, oldest row first, with the project's redaction rules applied. Restricted sets cannot be read with a key and answer 404.",
        parameters: [
          { name: "name", in: "query", required: true, schema: { type: "string", maxLength: 500 } },
          { name: "cursor", in: "query", description: "The next_cursor value from the previous page.", schema: { type: "string" } },
        ],
        responses: {
          "200": {
            description: "The set and one page of its rows. runId is the run a row was added from.",
            content: { "application/json": { schema: { type: "object", properties: { dataset: { type: "object", properties: { name: { type: "string" }, version: { type: "integer" } }, required: ["name", "version"] }, items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, input: { type: "string" }, expectedOutput: { type: ["string", "null"] }, runId: { type: ["string", "null"] } }, required: ["id", "input", "expectedOutput", "runId"] } }, next_cursor: { type: ["string", "null"] } }, required: ["dataset", "items", "next_cursor"] }, example: { dataset: { name: "Refunds", version: 4 }, items: [{ id: "item_01example", input: "Refund order 1042", expectedOutput: null, runId: "run_01example" }], next_cursor: null } } },
          },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
          "403": { $ref: "#/components/responses/Error" },
          "404": { $ref: "#/components/responses/Error" },
          "429": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/fixes": {
      get: {
        operationId: "listFixes",
        summary: "Fix notes for a failure fingerprint",
        description: "Returns the key's own project notes for one fingerprint, newest first (up to 20).",
        parameters: [{ name: "fingerprint", in: "query", required: true, schema: { type: "string", maxLength: 200 } }],
        responses: {
          "200": { description: "The notes.", content: { "application/json": { schema: { type: "object", properties: { fixes: { type: "array", items: { $ref: "#/components/schemas/Fix" } } }, required: ["fixes"] }, example: { fixes: [exampleFix] } } } },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
          "429": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
      post: {
        operationId: "addFix",
        summary: "Save a fix note under a failure fingerprint",
        description: "Stores a short note about how a failure was fixed for the key's own project. Notes pass through the project's redaction rules.",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", properties: { fingerprint: { type: "string", maxLength: 200 }, note: { type: "string", maxLength: 500 }, runId: { type: "string", maxLength: 200 }, release: { type: "string", maxLength: 200 } }, required: ["note"], description: "Send a fingerprint, or a runId that failed and the fingerprint is taken from the step whose error ended the run."  } } },
        },
        responses: {
          "201": { description: "The saved note.", content: { "application/json": { schema: { type: "object", properties: { fix: { $ref: "#/components/schemas/Fix" } }, required: ["fix"] }, example: { fix: exampleFix } } } },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
          "413": { $ref: "#/components/responses/Error" },
          "429": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/fixes/check": {
      get: {
        operationId: "checkFix",
        summary: "Did a fix work?",
        description: "Counts runs that failed the same way as a failed run (or an error group) since a fix, against the same length of time before it (up to 30 days). When that stretch holds under 20 runs, the last 30 days before the fix are used instead. A run is counted on the side where it started. A run that hit the error and is still running is left out until it ends; runningAfter counts those since the fix, and with any of them fixed, recovered and no_baseline become too_early. status, checked in this order: no_baseline or still_failing when it did not fail this way before; still_failing (2 or more failures since at half the earlier rate or more, or every run since failed and there were under 20 runs before); too_early (under 20 runs since); still_failing (any failure since at half the earlier rate or more, the half rate included); came_back (2 or more failures in the last 24 hours at half the earlier rate or more, or, checked right after no_baseline, a return after a clean stretch: the runs from the fix to its first failure since would alone have read fixed, and from that failure on 2 or more runs failed at half the earlier rate or more; returned is then true); weak_baseline (the earlier runs are too few, or the error too rare in them, for the runs since to show an improvement; with under 20 earlier runs, fixed needs at least 3 earlier failures and enough clean runs that luck explains them at most 5% of the time, and better is never given); fixed (no failures since, in any setup); error_gone (in place of fixed: no failures since, but a tool that came back empty in the runs that failed still does, see emptyStep, so read one of those runs); better (under half the earlier rate); recovered (in place of better, still_failing or came_back: every run that failed this way since was saved by a retry and ended with run_end, and the same rules applied to runs that ended on the error would say fixed); or not_comparable (the failing step names no trace and no tool or model, so no runs can be matched to it). Any run since that failed this way in a setup other than the compared one turns every status but better and came_back into still_failing; when a retry saved all of those runs, only fixed changes, to recovered. latestRunFailed reports a recurrence as a fact whatever the status.",
        parameters: [
          { name: "runId", in: "query", required: false, schema: { type: "string", maxLength: 200 }, description: "A failed run. Send this or group." },
          { name: "group", in: "query", required: false, schema: { type: "string", pattern: "^[0-9a-fA-F]{1,32}$" }, description: "An error group id from the Tracing page. Needs since." },
          { name: "since", in: "query", required: false, schema: { type: "string", maxLength: 200 }, description: "2h, 7d, a date, or a release name. Default: when the newest fix note for the run's failure was saved." },
        ],
        responses: {
          "200": { description: "Counts before and after the fix.", content: { "application/json": { schema: { type: "object", properties: { check: { $ref: "#/components/schemas/FixCheck" } }, required: ["check"] }, example: { check: { groupId: "3db86d95b9afcec3", since: "2026-12-09T10:00:00.000Z", runsBefore: 120, failedBefore: 9, runsAfter: 140, failedAfter: 0, status: "fixed", lastFailedRunId: null, lastFailedAt: null, cohort: { environment: "production", traceName: "support-agent", toolName: "search_docs", modelId: "", others: 0 } } } } } },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
          "404": { $ref: "#/components/responses/Error" },
          "429": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/runs/{runId}/cost": {
      get: {
        operationId: "getRunCost",
        summary: "One run's cost breakdown: per-step shares, wasted repeated calls and input-token growth",
        parameters: [{ name: "runId", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "The run's cost breakdown.",
            content: { "application/json": { schema: { type: "object", properties: { runId: { type: "string" }, totalUsd: { type: "number" }, wastedUsd: { type: "number" }, wastedShare: { type: "number" }, steps: { type: "array", items: { type: "object" } }, mostExpensive: { type: ["object", "null"] }, contextGrowth: { type: "array", items: { type: "object" } } }, required: ["runId", "totalUsd", "steps"] }, example: { runId: "run_01example", totalUsd: 0.04, steps: [{ spanId: "span_01example", name: "search_orders", costUsd: 0.03, share: 0.75, repeated: false }, { spanId: "span_02example", name: "search_orders", costUsd: 0.01, share: 0.25, repeated: true }], wastedUsd: 0.01, wastedShare: 0.25, mostExpensive: { spanId: "span_01example", name: "search_orders", costUsd: 0.03, share: 0.75, repeated: false }, contextGrowth: [] } } },
          },
          "401": { $ref: "#/components/responses/Error" },
          "404": { $ref: "#/components/responses/Error" },
          "503": { $ref: "#/components/responses/Error" },
        },
      },
    },
    "/api/v1/openapi.json": {
      get: {
        operationId: "getOpenApiDocument",
        summary: "This OpenAPI document",
        security: [],
        responses: { "200": { description: "The OpenAPI 3.1 document.", content: { "application/json": { schema: { type: "object" } } } } },
      },
    },
  },
  components: {
    securitySchemes: { apiKey: { type: "http", scheme: "bearer", description: "Project API key." } },
    responses: {
      Error: {
        description: "Error. Every error response is JSON with an error message; a key sent to the wrong region also carries code, region and ingestUrl.",
        content: { "application/json": { schema: { type: "object", properties: { error: { type: "string" }, code: { type: "string", description: "Machine-readable reason, for example wrong_region." }, region: { type: "string" }, ingestUrl: { type: "string" } }, required: ["error"] }, example: { error: "Invalid API key" } } },
      },
    },
    schemas: {
      FixCheck: {
        type: "object",
        description: "Runs in one setup that failed with an error group before and after a fix. A run counts on the side where it started.",
        properties: {
          groupId: { type: "string" },
          since: { type: "string", description: "When the fix took effect (ISO time)." },
          status: { type: "string", enum: ["fixed", "better", "still_failing", "too_early", "no_baseline", "came_back", "weak_baseline", "not_comparable", "recovered", "error_gone"] },
          runsBefore: { type: "integer" }, failedBefore: { type: "integer" },
          runsAfter: { type: "integer" }, failedAfter: { type: "integer" },
          recoveredBefore: { type: "integer", description: "Runs before the fix that failed this way but got past the error, usually because a retry saved them." },
          recoveredAfter: { type: "integer", description: "The same, for runs since the fix." },
          cleanRunsAfter: { type: "integer", description: "Runs since the fix that started before the first one that failed this way (all of them when none did)." },
          runsSinceReturn: { type: "integer", description: "Runs from the first one since the fix that failed this way onward." },
          otherErrorsAfter: { type: "integer", description: "Runs since the fix that did not fail this way, but where the same step failed with a different error." },
          runningAfter: { type: "integer", description: "Runs since the fix that hit the error and are still running, in any setup, so they are in none of the other counts. While there are any, status is never fixed, recovered or no_baseline." },
          runsNeeded: { type: ["integer", "null"], description: "About how many more clean runs would show the fix worked. 0 when they are in, null when it failed again or when more runs cannot show it (under 3 earlier failures)." },
          runsWithoutStep: { type: "integer", description: "Only present when no run since the fix reached the failing step: runs since in the same environment and trace name that did not reach it." },
          failedElsewhere: { type: "integer", description: "Runs since the fix that failed this way in a setup other than the compared one. Any of them rules out fixed." },
          recoveredElsewhere: { type: "integer", description: "Of the runs in failedElsewhere, how many a retry saved." },
          quietRunsBefore: { type: "integer", description: "Only present when the last 30 days were compared: runs right before the fix, after the last failure. Showing a fix takes at least twice as many clean runs." },
          emptyStep: {
            type: "object",
            description: "Only present when status is error_gone: a tool that came back empty (such as [] or {\"count\":0,\"orders\":[]}) in the runs that failed, hardly ever in good ones, and still does since the fix.",
            properties: {
              toolName: { type: "string" }, failedBefore: { type: "integer" }, emptyBefore: { type: "integer", description: "Of failedBefore, the runs where the tool came back empty." },
              runsAfter: { type: "integer", description: "Every ended run of the same agent since the fix, also those that did not reach the step that failed." }, emptyAfter: { type: "integer", description: "Of runsAfter, the runs where the tool came back empty and the step that failed did not go through after it: it did not run, failed in another way, or returned an error as its result. When the step that failed is a model call, every run where the tool came back empty counts." },
              lastRunId: { type: "string", description: "The newest run since the fix where the tool came back empty." },
            },
            required: ["toolName", "failedBefore", "emptyBefore", "runsAfter", "emptyAfter", "lastRunId"],
          },
          returned: { type: "boolean", description: "True when status is came_back because the fix held for a clean stretch and the failure then returned." },
          latestRunFailed: { type: "boolean", description: "The newest run since the fix, in the compared setup, failed this way. Independent of status: a check can read better while this is true." },
          lastFailedRunId: { type: ["string", "null"], description: "Newest run that still failed this way after the fix." },
          lastFailedAt: { type: ["string", "null"] },
          recent: {
            type: "object",
            description: "The last 24 hours of the after window, counted on its own. Only present when the fix is over two days old.",
            properties: { runs: { type: "integer" }, failed: { type: "integer" }, hours: { type: "integer" }, recovered: { type: "integer", description: "Of the failed runs, how many a retry saved." } },
            required: ["runs", "failed", "hours", "recovered"],
          },
          cohort: {
            type: "object",
            description: "The setup that was compared: environment, trace name and step (tool and model), the one where the error failed the most runs before the fix. Missing when it never failed before the fix; the counts then cover every run in the project. Empty text means the runs sent none.",
            properties: {
              environment: { type: "string" }, traceName: { type: "string" },
              toolName: { type: "string" }, modelId: { type: "string", description: "The step's model, when it has one. A step can have both a tool and a model." },
              others: { type: "integer", description: "Other setups with this error before the fix that were not checked." },
            },
            required: ["environment", "traceName", "toolName", "modelId", "others"],
          },
        },
        required: ["groupId", "since", "status", "runsBefore", "failedBefore", "runsAfter", "failedAfter", "lastFailedRunId", "lastFailedAt"],
      },
      Fix: {
        type: "object",
        properties: { id: { type: "string" }, fingerprint: { type: "string" }, note: { type: "string" }, runId: { type: ["string", "null"] }, release: { type: ["string", "null"] }, createdAt: { type: "string" } },
        required: ["id", "fingerprint", "note", "runId", "release", "createdAt"],
      },
      Failure: {
        type: "object",
        description: "The step whose error ended a run, with its error message trimmed to 500 characters and redacted. No payload bodies.",
        properties: {
          stepId: { type: "string" },
          stepName: { type: "string", description: "Tool name, else model id, else span type." },
          stepType: { type: "string" },
          stepIndex: { type: "integer", description: "Zero-based position among the run's spans, oldest first." },
          errorType: { type: ["string", "null"] },
          errorMessage: { type: ["string", "null"], maxLength: 500 },
          parentChain: { type: "array", items: { type: "string" }, description: "Names of the enclosing steps, outermost first." },
        },
        required: ["stepId", "stepName", "stepType", "stepIndex", "errorType", "errorMessage", "parentChain"],
      },
      Run: {
        type: "object",
        properties: {
          runId: { type: "string" },
          name: { type: "string" },
          status: { type: "string", enum: ["failed", "succeeded"], description: "failed when any step failed, even if the run recovered or is still running. outcome says how the run ended." },
          outcome: { type: "string", enum: ["running", "failed", "recovered", "succeeded"], description: "running: the run has not ended and a step ended in the last five minutes. failed: the run ended on an error, or went quiet after one. recovered: a step failed and the run got past it. succeeded: no step failed." },
          startedAt: { type: "string" },
          durationMs: { type: "number" },
          spanCount: { type: "integer" },
          totalCostUsd: { type: "number" },
          totalTokens: { type: "integer" },
          firstError: { type: ["string", "null"] },
        },
        required: ["runId", "name", "status", "outcome", "startedAt", "durationMs", "spanCount", "totalCostUsd", "totalTokens", "firstError"],
      },
    },
  },
} as const;
