import { openApiV1 } from "@/lib/openapi-v1";

/** Public OpenAPI 3.1 description of the /api/v1 endpoints. */
export function GET() {
  return Response.json(openApiV1, { headers: { "Cache-Control": "public, max-age=300" } });
}
