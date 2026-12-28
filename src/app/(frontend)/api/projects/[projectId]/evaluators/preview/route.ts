import { customerFetch } from "@/lib/customer-fetch";
import { NextRequest, NextResponse } from "next/server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { denyWithoutEditAccess } from "@/lib/edit-access";
import { estimateWeekly, pickPreviewRuns, PREVIEW_DAYS, type PreviewRun } from "@/lib/evaluator-preview";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { liveModel, ownChatBody, ownConnectionModel, ownKeyErrorMessage, type ChatMessage } from "@/lib/llm-providers";
import { JUDGE_MAX_OUTPUT_TOKENS } from "@/lib/ai-cost";
import { AI_DOWN_MESSAGE, hasVerdict, hostedProblem, noReply, readGrade } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { hostedKey } from "@/lib/hosted-keys";
import { denyProjectAccess } from "@/lib/project-route-access";
import { redactJudgeText } from "@/lib/judge-redaction";
import { readJudgeRun } from "@/lib/judge-run";
import { listTraces, traceStats } from "@/lib/tinybird";
import { checkTrigger, judgeModel, judgeRubric, MAX_CRITERIA_LENGTH, DEFAULT_JUDGE_MODEL, type RuleTrigger } from "@/../convex/autoScoring";

type Body = { type?: string; criteria?: string; model?: string; trigger?: RuleTrigger; sampleRate?: number; template?: string };
type Result = { runId: string; input: string; output: string; passed: boolean | null; reason: string };

/** Tries an AI judge (code rules are checked in the browser on the returned outputs) that is not saved yet on the project's five newest matching runs, and estimates its weekly volume and cost. Nothing is stored. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const denied = await denyProjectAccess(request, projectId);
  if (denied) return denied;
  const convex = await getAuthedConvexClient();
  const readOnly = await denyWithoutEditAccess(convex, projectId, "Your role can read evaluators but not try one out. Ask a developer or an admin in your workspace.");
  if (readOnly) return readOnly;
  let body: Body;
  try { body = await request.json() as Body; } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 422 }); }
  const criteria = typeof body.criteria === "string" ? body.criteria.trim() : "";
  const judge = body.type === "llm_judge";
  if (!criteria || (!judge && body.type !== "code")) return NextResponse.json({ error: "Send the evaluator type and its rule or rubric." }, { status: 422 });
  if (criteria.length > MAX_CRITERIA_LENGTH) return NextResponse.json({ error: "The rule or rubric is too long" }, { status: 422 });
  const problem = checkTrigger(body.trigger);
  if (problem) return NextResponse.json({ error: problem }, { status: 422 });
  const now = Date.now();
  const week = { fromMs: now - PREVIEW_DAYS * 86_400_000, toMs: now };
  const [list, stats] = await Promise.all([listTraces(projectId, { ...week, pageSize: 50, sort: "startedAt", direction: "desc" }), traceStats(projectId, week)]);
  const rows: PreviewRun[] = list.rows;
  const matching = pickPreviewRuns(rows, body.trigger, 50);
  const share = rows.length ? matching.length / rows.length : 0;
  const sampleRate = Math.min(Math.max(Number(body.sampleRate ?? 1) || 1, 0), 1);
  const { own, stop } = judge ? await openOwnConnection(convex, projectId) : { own: null };
  if (stop) return stop;
  const estimate = estimateWeekly({ weeklyRuns: Math.round(stats.traces * (body.trigger?.when === "failed" ? stats.errors / Math.max(stats.traces, 1) : 1) * (body.trigger?.modelContains ? share : 1)), recent: matching, trigger: body.trigger, sampleRate, judge, model: body.model, wholeRun: body.template === "looks_wrong", ownKey: Boolean(own) });
  const results: Result[] = [];
  let note: string | null = matching.length ? null : "No run from the last 7 days matches this rule yet, so there is nothing to try it on.";
  for (const run of matching.slice(0, 5)) {
    const base = { runId: run.runId, input: run.inputPreview, output: run.outputPreview };
    // Code rules are checked in the browser against these outputs, so a pasted regular expression never runs on the server.
    if (!judge) { results.push({ ...base, passed: null, reason: "" }); continue; }
    const key = own?.apiKey ?? hostedKey("OPENAI_API_KEY");
    if (!key) { note = AI_DOWN_MESSAGE; break; }
    const whole = body.template === "looks_wrong" ? await readJudgeRun(projectId, run.runId) : null;
    // This check reads finished runs only, live as well as here.
    if (body.template === "looks_wrong" && !whole) continue;
    const configured = liveModel(judgeModel(body.model)?.id ?? DEFAULT_JUDGE_MODEL);
    const model = own ? ownConnectionModel(own.provider, own.model, configured) : configured;
    const messages: ChatMessage[] = [{ role: "system", content: `${judgeRubric({ prompt: criteria, template: body.template }, criteria)}\nReturn only JSON: {"passed": boolean, "explanation": string}.` }, { role: "user", content: JSON.stringify(whole ? { input: redactJudgeText(whole.input), ...whole.run, output: redactJudgeText(whole.output) } : { input: run.inputPreview, output: run.outputPreview }) }];
    const ai = await startAi({ convex, projectId, own, check: true, calls: [{ model, input: messages.map((message) => message.content), maxOutputTokens: JUDGE_MAX_OUTPUT_TOKENS }] });
    if (!ai.ok) { note = ai.error; break; }
    const reply = await ai.run(() => tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model, operation: "Evaluator test", keySource: own ? "project" : "server", usage: openAiUsage }, () => (own ? customerFetch : fetch)(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ ...ownChatBody(model, messages, { temperature: 0, json: true }), ...ai.judgeLimit(model) }) })), hasVerdict).catch(noReply(own));
    const problem = own ? null : hostedProblem(reply);
    if (problem || !reply) { note = problem; break; }
    const { response } = reply;
    if (!response.ok) { results.push({ ...base, passed: null, reason: ownKeyErrorMessage(response.status) }); continue; }
    const grade = readGrade(reply);
    results.push(grade ? { ...base, passed: grade.passed ?? grade.score! >= 0.5, reason: String(grade.explanation ?? "") } : { ...base, passed: null, reason: "The judge's answer had no verdict that could be read." });
  }
  if (!note && !results.length) note = "None of the newest runs has finished yet, and this check reads finished runs only.";
  return NextResponse.json({ results, note, estimate, ownKey: Boolean(own), weeklyRuns: stats.traces });
}
