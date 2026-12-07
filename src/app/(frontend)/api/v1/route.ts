import { V1_ENDPOINTS } from "@/lib/api-v1-index";

/** Unauthenticated index of the public API so developers and agents can discover it. */
export function GET() {
  return Response.json(
    { endpoints: V1_ENDPOINTS, authentication: "Send the project API key as a Bearer token in the Authorization header." },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
