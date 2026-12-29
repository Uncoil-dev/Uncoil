import { customerFetch } from "@/lib/customer-fetch";
import { NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { LOOKS_WRONG } from "@/../convex/autoScoring";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { denyWithoutEditAccess } from "@/lib/edit-access";
import { runCodeRule } from "@/lib/evaluator-rules";
import { DEFAULT_SMALL_MODEL, ownChatBody, ownKeyErrorMessage, type ChatMessage } from "@/lib/llm-providers";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { JUDGE_MAX_OUTPUT_TOKENS } from "@/lib/ai-cost";
import { AI_DOWN_MESSAGE, hasVerdict, hostedProblem, noReply, readGrade } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { hostedKey } from "@/lib/hosted-keys";

type Body = { projectId: string; evaluatorId: string; traceId: string; output: string; expectedOutput?: string };

export async function POST(request: NextRequest) {
  let body: Body;
  try { body = await request.json() as Body; } catch { return Response.json({ error: "Invalid JSON body" }, { status: 422 }); }
  const invalid = (["projectId", "evaluatorId", "traceId", "output"] as const).find((field) => typeof body?.[field] !== "string" || !body[field]);
  if (invalid) return Response.json({ error: `${invalid} must be a non-empty string` }, { status: 422 });
  let convex;
  try {
    convex = await getAuthedConvexClient();
  } catch (error) {
    console.error("Evaluator auth/configuration failed:", error);
    return Response.json({ error: "Authentication or Convex configuration is unavailable" }, { status: 503 });
  }
  let evaluator;
  try {
    const denied = await denyWithoutEditAccess(convex, body.projectId, "Your role can read evaluator results but not run an evaluator. Ask a developer or an admin in your workspace.");
    if (denied) return denied;
    evaluator = await convex.query(api.evaluators.get, { projectId: body.projectId as never, evaluatorId: body.evaluatorId as never });
  } catch (error) {
    console.error("Evaluator lookup failed:", error);
    return Response.json({ error: "Evaluator access could not be verified" }, { status: 403 });
  }
  if (!evaluator) return Response.json({ error: "Evaluator not found or inactive" }, { status: 404 });
  // Only the answer is sent here. Without the run's steps this check would call every action made up.
  if (evaluator.template === "looks_wrong") return Response.json({ error: `"${LOOKS_WRONG.label}" reads the whole run. Use "Run on past runs" on the Evaluators page instead.` }, { status: 422 });
  let value: number;
  if (evaluator.type === "code") {
    try { value = runCodeRule(evaluator.criteria, body.output, body.expectedOutput); } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Code evaluator failed" }, { status: 422 }); }
  } else {
    const { own, stop } = await openOwnConnection(convex, body.projectId);
    if (stop) return stop;
    const key = own?.apiKey ?? hostedKey("OPENAI_API_KEY");
    if (!key) return Response.json({ error: AI_DOWN_MESSAGE }, { status: 503 });
    const model = own?.model ?? DEFAULT_SMALL_MODEL;
    const messages: ChatMessage[] = [{ role: "system", content: "Evaluate the response against the criteria. Return only JSON: {\"score\": number between 0 and 1, \"reason\": string}." }, { role: "user", content: JSON.stringify({ criteria: evaluator.criteria, output: body.output, expectedOutput: body.expectedOutput }) }];
    const ai = await startAi({ convex, projectId: body.projectId, own, check: true, calls: [{ model, input: messages.map((message) => message.content), maxOutputTokens: JUDGE_MAX_OUTPUT_TOKENS }] });
    if (!ai.ok) return Response.json({ error: ai.error }, { status: ai.status });
    const reply = await ai.run(() => tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model, operation: "AI judge", keySource: own ? "project" : "server", usage: openAiUsage }, () => (own ? customerFetch : fetch)(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify({ ...ownChatBody(model, messages, { temperature: 0, json: true }), ...ai.judgeLimit(model) }) })), (result) => hasVerdict(result, true)).catch(noReply(own));
    const problem = own ? null : hostedProblem(reply);
    if (problem || !reply) return Response.json({ error: problem }, { status: 503 });
    const { response } = reply;
    if (!response.ok) return Response.json({ error: ownKeyErrorMessage(response.status) }, { status: response.status });
    const grade = readGrade(reply, true);
    if (!grade) return Response.json({ error: "The judge's answer had no score that could be read." }, { status: 502 });
    const reason = typeof grade.reason === "string" ? grade.reason : undefined;
    value = Math.max(0, Math.min(1, grade.score!));
    await convex.mutation(api.evaluation.createScore, { projectId: body.projectId as never, traceId: body.traceId, name: evaluator.name, value, dataType: "numeric", source: "llm", comment: reason });
    return Response.json({ value, reason });
  }
  await convex.mutation(api.evaluation.createScore, { projectId: body.projectId as never, traceId: body.traceId, name: evaluator.name, value, dataType: "numeric", source: "code", comment: evaluator.criteria });
  return Response.json({ value });
}
