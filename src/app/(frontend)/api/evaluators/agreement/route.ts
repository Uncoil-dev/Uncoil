import { customerFetch } from "@/lib/customer-fetch";
import { NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { denyWithoutEditAccess } from "@/lib/edit-access";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { DEFAULT_SMALL_MODEL, liveModel, ownChatBody, ownConnectionModel, ownKeyErrorMessage, type ChatMessage } from "@/lib/llm-providers";
import { JUDGE_MAX_OUTPUT_TOKENS } from "@/lib/ai-cost";
import { AI_DOWN_MESSAGE, hasVerdict, hostedProblem, noReply, readGrade } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { hostedKey } from "@/lib/hosted-keys";
import { redactJudgeText } from "@/lib/judge-redaction";
import { readJudgeRun } from "@/lib/judge-run";
import { judgeRubric } from "@/../convex/autoScoring";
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
  const key = own?.apiKey ?? hostedKey("OPENAI_API_KEY");
  if (!key) return Response.json({ error: AI_DOWN_MESSAGE }, { status: 503 });
  const configured = liveModel(setup.config?.model || DEFAULT_SMALL_MODEL);
  const model = own ? ownConnectionModel(own.provider, own.model, configured) : configured;
  const prompt = judgeRubric(setup.config ?? {}, setup.evaluator.criteria);
  const wholeRun = setup.config?.template === "looks_wrong";
  const pairs: AgreementPair[] = [];
  let stopped: { error: string; status: number } | null = null;
  for (const item of items) {
    const traceId = item.traceId as string;
    const run = wholeRun ? (await readJudgeRun(body.projectId, traceId))?.run : undefined;
    // This check reads finished runs only, live as well as here.
    if (wholeRun && !run) continue;
    const messages: ChatMessage[] = [{ role: "system", content: `${prompt}\nReturn only JSON with score, passed, and explanation. score must be between 0 and 1.` }, { role: "user", content: JSON.stringify({ input: redactJudgeText(clip(item.input)), ...run, output: redactJudgeText(clip(item.output)) }) }];
    const ai = await startAi({ convex, projectId: body.projectId, own, check: true, calls: [{ model, input: messages.map((message) => message.content), maxOutputTokens: JUDGE_MAX_OUTPUT_TOKENS }] });
    if (!ai.ok) { stopped = ai; break; }
    const reply = await ai.run(() => tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model, operation: "AI judge agreement check", keySource: own ? "project" : "server", usage: openAiUsage }, () => (own ? customerFetch : fetch)(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify({ ...ownChatBody(model, messages, { temperature: 0, json: true }), ...ai.judgeLimit(model) }) })), hasVerdict).catch(noReply(own));
    const problem = own ? null : hostedProblem(reply);
    if (problem || !reply) return Response.json({ error: problem }, { status: 503 });
    const { response } = reply;
    if (!response.ok) return Response.json({ error: ownKeyErrorMessage(response.status) }, { status: response.status });
    const grade = readGrade(reply);
    if (!grade) return Response.json({ error: "The judge's answer had no verdict that could be read." }, { status: 502 });
    pairs.push({ traceId, human: verdicts.get(traceId) as boolean, judge: grade.passed ?? grade.score! >= 0.5 });
  }
  if (!stopped && !pairs.length) return Response.json({ error: "None of those runs has finished, and this check reads finished runs only." }, { status: 422 });
  if (stopped && !pairs.length) return Response.json({ error: stopped.error }, { status: stopped.status });
  return Response.json({ ...summariseAgreement(pairs), stoppedByLimit: stopped !== null });
}
