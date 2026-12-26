import type { ConvexHttpClient } from "convex/browser";
import { getProjectLlm, type ProjectLlm } from "@/lib/project-llm";

/** Opens the project's own model connection for a route. When `stop` is set the route must return it and call no model at all. */
export async function openOwnConnection(convex: ConvexHttpClient, projectId: string): Promise<{ own: ProjectLlm | null; stop?: undefined } | { own?: undefined; stop: Response }> {
  try {
    return { own: await getProjectLlm(convex, projectId) };
  } catch (error) {
    // getProjectLlm only throws sentences written for the person.
    return { stop: Response.json({ error: error instanceof Error ? error.message : "This project's own AI connection can't be used." }, { status: 409 }) };
  }
}
