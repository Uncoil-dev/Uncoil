import { NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { denyWithoutEditAccess } from "@/lib/edit-access";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { DEFAULT_SMALL_MODEL, jsonAnswer, liveModel, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { AI_CHECK_LIMIT_MESSAGE } from "@/lib/plan-limits";
import { MAX_AGREEMENT_RUNS, summariseAgreement, type AgreementPair } from "@/lib/judge-agreement";

type Item = { traceId?: unknown; input?: unknown; output?: unknown };
type Body = { projectId?: unknown; evaluatorId?: unknown; items?: unknown };

const clip = (value: unknown) => (typeof value === "string" ? value.slice(0, 6000) : "");

/**
 * Runs an AI judge on runs the person has already labelled and reports how often it agrees with them.
 * Every judge call on Uncoil's key is taken from the same AI check allowance as live grading; a project's own key is not counted.
 */
export async function POST(request: NextRequest) {
  let body: Body;
  try { body = await request.json() as Body; } catch { return Response.json({ error: "Invalid JSON body" }, { status: 422 }); }
  if (typeof body.projectId !== "string" || !body.projectId || typeof body.evaluatorId !== "string" || !body.evaluatorId) return Response.json({ error: "projectId and evaluatorId must be non-empty strings" }, { status: 422 });
  if (!Array.isArray(body.items) || !body.items.length) return Response.json({ error: "items must be a non-empty list" }, { status: 422 });
  let convex;
  try { convex = await getAuthedConvexClient(); } catch { return Response.json({ error: "Authentication or Convex configuration is unavailable" }, { status: 503 }); }
  let setup;
  try {
    const denied = await denyWithoutEditAccess(convex, body.projectId, "Your role can label runs but not run this comparison. Ask a developer or an admin in your workspace.");
    if (denied) return denied;
    setup = await convex.query(api.evaluators.agreementSetup, { projectId: body.projectId as never, evaluatorId: body.evaluatorId as never, limit: MAX_AGREEMENT_RUNS });
  } catch { return Response.json({ error: "Evaluator access could not be verified" }, { status: 403 }); }
  if (!setup) return Response.json({ error: "Evaluator not found" }, { status: 404 });
  if (setup.evaluator.type !== "llm_judge") return Response.json({ error: "Only AI checks can be compared with your labels" }, { status: 422 });
  // The person's verdicts come from the database, never from the request: only the run text is sent in.
  const verdicts = new Map(setup.runs.map((run) => [run.traceId, run.good]));
  const items = (body.items as Item[]).filter((item) => typeof item?.traceId === "string" && verdicts.has(item.traceId)).slice(0, MAX_AGREEMENT_RUNS);
  if (!items.length) return Response.json({ error: "None of those runs have a Good or Bad label" }, { status: 422 });
  const { own, stop } = await openOwnConnection(convex, body.projectId);
  if (stop) return stop;
  const key = own?.apiKey ?? process.env.OPENAI_API_KEY;
  if (!key) return Response.json({ error: "Add a model connection in Project settings to compare an AI check with your labels" }, { status: 503 });
  const configured = liveModel(setup.config?.model || DEFAULT_SMALL_MODEL);
  const model = own ? ownConnectionModel(own.provider, own.model, configured) : configured;
  const prompt = setup.config?.prompt || setup.evaluator.criteria;
  const pairs: AgreementPair[] = [];
  let stoppedByLimit = false;
  for (const item of items) {
    const traceId = item.traceId as string;
    if (!own && (await convex.mutation(api.evaluators.useAiCheck, { projectId: body.projectId as never })) !== true) { stoppedByLimit = true; break; }
    const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model, operation: "AI judge agreement check", keySource: own ? "project" : "server", usage: openAiUsage }, () => fetch(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify(ownChatBody(model, [{ role: "system", content: `${prompt}\nReturn only JSON with score, passed, and explanation. score must be between 0 and 1.` }, { role: "user", content: JSON.stringify({ input: clip(item.input), output: clip(item.output) }) }], { temperature: 0, json: true })) }));
    if (!response.ok) return Response.json({ error: own ? ownKeyErrorMessage(response.status) : data.error?.message || "Judge request failed" }, { status: response.status });
    try {
      const parsed = jsonAnswer(data.choices?.[0]?.message?.content) as { score?: number; passed?: boolean };
      const score = Number(parsed.score);
      pairs.push({ traceId, human: verdicts.get(traceId) as boolean, judge: typeof parsed.passed === "boolean" ? parsed.passed : score >= 0.5 });
    } catch { return Response.json({ error: "Judge returned invalid JSON" }, { status: 502 }); }
  }
  if (!pairs.length) return Response.json({ error: AI_CHECK_LIMIT_MESSAGE }, { status: 429 });
  return Response.json({ ...summariseAgreement(pairs), stoppedByLimit });
}
