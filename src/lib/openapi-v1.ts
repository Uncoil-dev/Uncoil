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
        ],
        responses: {
          "200": {
            description: "Runs for the project.",
            content: { "application/json": { schema: { type: "object", properties: { runs: { type: "array", items: { $ref: "#/components/schemas/Run" } } }, required: ["runs"] } } },
          },
          "400": { $ref: "#/components/responses/Error" },
          "401": { $ref: "#/components/responses/Error" },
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
        description: "Error.",
        content: { "application/json": { schema: { type: "object", properties: { error: { type: "string" } }, required: ["error"] } } },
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
