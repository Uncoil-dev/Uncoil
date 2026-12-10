import { projectForApiKeyRequest } from "@/lib/api-key-auth";

/** Tells a Bearer API key which project it belongs to. */
export async function GET(request: Request) {
  const auth = await projectForApiKeyRequest(request, "runtime");
  if ("error" in auth) return auth.error;
  return Response.json({ project: { id: auth.projectId, name: auth.projectName } });
}
