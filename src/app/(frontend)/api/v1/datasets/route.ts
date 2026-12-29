import { api } from "convex/_generated/api";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { hashApiKey } from "@/lib/api-keys";
import { getConvexClient } from "@/lib/convex";
import { reportHandledError } from "@/lib/crash-report";
import { privateJson } from "@/lib/private-json";
import { redactString } from "@/lib/redaction";

/** Read-only rows of one test set in the key's own project, oldest first, with the project's redaction rules applied. */
export async function GET(request: Request) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const params = new URL(request.url).searchParams;
  const name = params.get("name")?.trim();
  const cursor = params.get("cursor");
  if (!name || name.length > 500 || (cursor && cursor.length > 2000)) return privateJson({ error: "Invalid query. name: the name of a test set." }, { status: 400 });

  const rules = auth.redactionRules?.length ? auth.redactionRules : undefined;
  try {
    const set = await getConvexClient().query(api.datasets.readWithKey, { apiKeyHash: hashApiKey(request.headers.get("authorization")!.slice(7).trim()), name, cursor: cursor || null });
    if (!set) return privateJson({ error: "No test set with this name that an API key can read. Restricted sets open only for the people they are shared with." }, { status: 404 });
    return privateJson({
      dataset: { name: set.name, version: set.version },
      items: set.rows.map((row) => ({ id: row.id, input: redactString(row.input, rules), expectedOutput: row.expectedOutput === undefined ? null : redactString(row.expectedOutput, rules), runId: row.traceId ?? null })),
      next_cursor: set.nextCursor,
    });
  } catch (error) {
    await reportHandledError("GET /api/v1/datasets", error);
    return privateJson({ error: "Test sets are temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
