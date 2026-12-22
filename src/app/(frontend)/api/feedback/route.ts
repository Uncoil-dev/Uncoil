import { NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { keyAccessError, lookupProjectByKeyHash } from "@/lib/api-key-auth";
import { FEEDBACK_WAITING, feedbackRefusal, withConflictRetry } from "@/lib/feedback-answers";
import { getConvexClient } from "@/lib/convex";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";

type Body = {
  projectId: string;
  traceId: string;
  value: number | boolean | string;
  dataType?: "numeric" | "boolean" | "categorical" | "text";
  name?: string;
  comment?: string;
  kind?: "thumb" | "star" | "text";
  reason?: string;
  spanId?: string;
  endUserId?: string;
  dedupeKey?: string;
};

export async function POST(request: NextRequest) {
  let body: Body;
  try { body = await request.json() as Body; } catch { return Response.json({ error: "Invalid JSON body" }, { status: 422 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "Request body must be a JSON object" }, { status: 422 });
  // Older Python clients serialize absent options as null.
  for (const field of ["dataType", "spanId", "comment", "reason", "endUserId", "dedupeKey"] as const) {
    if (body[field] === null) delete body[field];
  }
  for (const field of ["projectId", "traceId"] as const) {
    if (!body[field]) return Response.json({ error: `${field} is required` }, { status: 422 });
  }
  for (const field of ["projectId", "traceId", "spanId", "name", "comment", "reason", "endUserId", "dedupeKey"] as const) {
    if (body[field] !== undefined && typeof body[field] !== "string") return Response.json({ error: `${field} must be text` }, { status: 422 });
  }
  if (!body.traceId.trim()) return Response.json({ error: "traceId is required" }, { status: 422 });
  if (body.value === undefined) return Response.json({ error: "value is required" }, { status: 422 });
  if (!["number", "boolean", "string"].includes(typeof body.value)) return Response.json({ error: "value must be a number, true/false, or text" }, { status: 422 });
  if (body.kind !== undefined && !["thumb", "star", "text"].includes(body.kind)) return Response.json({ error: "kind must be thumb, star or text" }, { status: 422 });
  if (body.dataType !== undefined) {
    const expected = { numeric: "number", boolean: "boolean", categorical: "string", text: "string" }[body.dataType as string];
    if (!expected) return Response.json({ error: "dataType must be numeric, boolean, categorical or text" }, { status: 422 });
    if (typeof body.value !== expected) return Response.json({ error: `value must be ${expected === "number" ? "a number" : expected === "boolean" ? "true or false" : "text"} when dataType is ${body.dataType}` }, { status: 422 });
  }
  if (typeof body.value === "string" && (!body.value.trim() || body.value.length > 1000)) return Response.json({ error: "a text value must have 1 to 1,000 characters" }, { status: 422 });
  // A named score sent as kind "text" takes its type from the value instead.
  if (body.kind !== undefined && body.dataType === undefined && !(body.name && body.kind === "text")) {
    const expected = { thumb: "boolean", star: "number", text: "string" }[body.kind];
    if (typeof body.value !== expected) return Response.json({ error: `value must be ${expected === "number" ? "a number" : expected === "boolean" ? "true or false" : "text"} when kind is ${body.kind}` }, { status: 422 });
  }
  const bearer = request.headers.get("authorization");
  if (bearer?.startsWith("Bearer ") && isUncoilApiKey(bearer.slice(7).trim())) {
    const apiKey = bearer.slice(7).trim();
    const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
    if (wrongRegion) return wrongRegion;
    try {
      const convex = getConvexClient();
      const project = await lookupProjectByKeyHash(hashApiKey(apiKey));
      if (!project || project._id !== body.projectId) return Response.json({ error: "Invalid API key" }, { status: 401 });
      const denied = keyAccessError(project, "send");
      if (denied) return denied;
      const id = await withConflictRetry(() => convex.mutation(api.evaluationEngine.recordApiFeedback, {
        projectId: project._id,
        internalSecret: process.env.EVALUATION_INTERNAL_SECRET || "",
        traceId: body.traceId,
        spanId: body.spanId,
        kind: body.kind || (typeof body.value === "number" ? "star" : typeof body.value === "boolean" ? "thumb" : "text"),
        value: body.value,
        dataType: body.dataType ?? (body.name && body.kind === "text"
          ? typeof body.value === "number" ? "numeric" : typeof body.value === "boolean" ? "boolean" : "text"
          : undefined),
        scoreName: body.name?.trim(),
        reason: body.reason,
        comment: body.comment?.trim(),
        endUserId: body.endUserId,
        dedupeKey: body.dedupeKey,
      }));
      // No id means the run is not stored yet: the feedback is kept and attached when the run arrives.
      if (!id) return Response.json(FEEDBACK_WAITING, { status: 202 });
      return Response.json({ ok: true, feedbackId: id }, { status: 201 });
    } catch (error) {
      const refusal = feedbackRefusal(error);
      if (refusal) return Response.json({ error: refusal.message }, { status: refusal.status });
      // The key was accepted above, so a failure here is not about access.
      console.error("API-key feedback submission failed:", error);
      return Response.json({ error: "Feedback could not be saved. Try again." }, { status: 503 });
    }
  }

  let convex;
  try { convex = await getAuthedConvexClient(); } catch (error) { console.error("Feedback auth/configuration failed:", error); return Response.json({ error: "Authentication or Convex configuration is unavailable" }, { status: 503 }); }
  try {
    const id = await convex.mutation(api.evaluationEngine.recordFeedback, {
      projectId: body.projectId as never,
      traceId: body.traceId,
      spanId: body.spanId,
      kind: body.kind || (typeof body.value === "number" ? "star" : typeof body.value === "boolean" ? "thumb" : "text"),
      value: body.value,
      reason: body.reason,
      comment: body.comment?.trim(),
      endUserId: body.endUserId,
      dedupeKey: body.dedupeKey,
    });
    return Response.json({ ok: true, scoreId: id }, { status: 201 });
  } catch (error) {
    console.error("Feedback submission failed:", error);
    return Response.json({ error: "Feedback could not be recorded" }, { status: 403 });
  }
}
