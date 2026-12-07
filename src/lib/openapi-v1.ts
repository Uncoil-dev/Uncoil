/** OpenAPI 3.1 description of the public, API-key authenticated /api/v1 endpoints. */
export const openApiV1 = {
  openapi: "3.1.0",
  info: {
    title: "Uncoil API",
    version: "1.0.0",
    description: "Read-only endpoints for the project an API key belongs to.",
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
          { name: "status", in: "query", schema: { type: "string", enum: ["any", "failed", "succeeded"], default: "any" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 20, default: 10 } },
          { name: "sinceMinutes", in: "query", schema: { type: "integer", minimum: 1, maximum: 10080, default: 1440 } },
          { name: "agentName", in: "query", schema: { type: "string", maxLength: 200 } },
          { name: "minCostUsd", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "minDurationMs", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "model", in: "query", schema: { type: "string" } },
          { name: "cursor", in: "query", description: "The next_cursor value from the previous page.", schema: { type: "string" } },
        ],
        responses: {
          "200": {
            description: "Runs for the project.",
            content: { "application/json": { schema: { type: "object", properties: { runs: { type: "array", items: { $ref: "#/components/schemas/Run" } }, next_cursor: { type: ["string", "null"] } }, required: ["runs", "next_cursor"] } } },
          },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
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
            content: { "application/json": { schema: { type: "object", properties: { project: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } }, required: ["id", "name"] } }, required: ["project"] } } },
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
          "200": { description: "The run.", content: { "application/json": { schema: { type: "object", properties: { run: { $ref: "#/components/schemas/Run" } }, required: ["run"] } } } },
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
            content: { "application/json": { schema: { type: "object", properties: { runId: { type: "string" }, total: { type: "integer" }, spans: { type: "array", items: { type: "object" } } }, required: ["runId", "total", "spans"] } } },
          },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
          "404": { $ref: "#/components/responses/Error" },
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
            content: { "application/json": { schema: { type: "object", properties: { runId: { type: "string" }, totalUsd: { type: "number" }, wastedUsd: { type: "number" }, wastedShare: { type: "number" }, steps: { type: "array", items: { type: "object" } }, mostExpensive: { type: ["object", "null"] }, contextGrowth: { type: "object" } }, required: ["runId", "totalUsd", "steps"] } } },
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
        content: { "application/json": { schema: { type: "object", properties: { error: { type: "string" }, code: { type: "string", description: "Machine-readable reason, for example wrong_region." }, region: { type: "string" }, ingestUrl: { type: "string" } }, required: ["error"] } } },
      },
    },
    schemas: {
      Run: {
        type: "object",
        properties: {
          runId: { type: "string" },
          name: { type: "string" },
          status: { type: "string", enum: ["failed", "succeeded"] },
          startedAt: { type: "string" },
          durationMs: { type: "number" },
          spanCount: { type: "integer" },
          totalCostUsd: { type: "number" },
          totalTokens: { type: "integer" },
          firstError: { type: ["string", "null"] },
        },
        required: ["runId", "name", "status", "startedAt", "durationMs", "spanCount", "totalCostUsd", "totalTokens", "firstError"],
      },
    },
  },
} as const;
