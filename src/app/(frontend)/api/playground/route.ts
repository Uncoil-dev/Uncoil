import { customerFetch } from "@/lib/customer-fetch";
import { NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { denyWithoutEditAccess } from "@/lib/edit-access";
import { compilePrompt, MAX_PLAYGROUND_MODELS } from "@/lib/prompt-utils";
import { readJson } from "@/lib/safe-json";
import { buildOpenAiBody, DEFAULT_OPENAI_MODEL } from "@/lib/openai-chat";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl, type ProjectLlm } from "@/lib/project-llm";
import { ANSWER_MAX_OUTPUT_TOKENS } from "@/lib/ai-cost";
import { AI_DOWN_MESSAGE, hostedAiError } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { hostedKey } from "@/lib/hosted-keys";
import { isClaudeModel, ownKeyErrorMessage } from "@/lib/llm-providers";
import { anthropicUsage, openAiUsage, traceOperation, tracedProviderCall, type ProviderOutcome } from "@/lib/llm-trace";

type PlaygroundBody = { projectId?: string; prompt?: string; variables?: Record<string, unknown>; model?: string; models?: string[]; temperature?: number };
export type PlaygroundResult = { model: string; output: string; latencyMs: number; inputTokens?: number; outputTokens?: number; error?: string };

const MAX_PROMPT = 100_000;
const MAX_VALUE = 20_000;
const TIMEOUT_MS = 60_000;

function providerFor(model: string) {
  return /^claude/i.test(model) ? "anthropic" : "openai";
}
const PROVIDER_NAMES = { openai: "OpenAI", anthropic: "Anthropic" } as const;

/** Which providers can run. A project's own model connection (LLM Connections) runs every model; otherwise the server's keys decide. */
function configured(own: ProjectLlm | null) {
  if (own) return { openai: true, anthropic: true };
  return { openai: Boolean(hostedKey("OPENAI_API_KEY")), anthropic: Boolean(hostedKey("ANTHROPIC_API_KEY")) };
}

async function authorise(projectId: string, toRun = false): Promise<{ denied: Response } | { denied?: never; own: ProjectLlm | null; convex: Awaited<ReturnType<typeof getAuthedConvexClient>> }> {
  let convex;
  try { convex = await getAuthedConvexClient(); } catch (error) {
    console.error("Playground auth/configuration failed:", error);
    return { denied: Response.json({ error: "Authentication or Convex configuration is unavailable" }, { status: 503 }) };
  }
  try {
    const project = await convex.query(api.projects.getProject, { projectId: projectId as never });
    if (!project) return { denied: Response.json({ error: "Project not found or access denied" }, { status: 403 }) };
    const denied = toRun ? await denyWithoutEditAccess(convex, projectId, "Your role can read prompts but not run them. Ask a developer or an admin in your workspace.") : null;
    if (denied) return { denied };
  } catch (error) {
    console.error("Playground project lookup failed:", error);
    return { denied: Response.json({ error: "Project access could not be verified" }, { status: 403 }) };
  }
  const { own, stop } = await openOwnConnection(convex, projectId);
  return stop ? { denied: stop } : { own, convex };
}

export async function GET(request: NextRequest) {
  const projectId = request.nextUrl.searchParams.get("projectId");
  if (!projectId) return Response.json({ error: "projectId is required" }, { status: 422 });
  const access = await authorise(projectId);
  if (access.denied) return access.denied;
  return Response.json({ providers: configured(access.own) });
}

type RunOutcome = ProviderOutcome<Omit<PlaygroundResult, "model" | "latencyMs">>;

async function runOpenAi(model: string, text: string, temperature: number, signal: AbortSignal): Promise<RunOutcome> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", signal, headers: { "content-type": "application/json", authorization: "Bearer " + hostedKey("OPENAI_API_KEY") }, body: JSON.stringify(buildOpenAiBody(model, [{ role: "user", content: text }], { temperature, maxOutputTokens: ANSWER_MAX_OUTPUT_TOKENS })) });
  const data = await readJson<{ choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } }>(response);
  const usage = openAiUsage(data);
  if (!response.ok) return { value: { output: "", error: hostedAiError(response.status, data.error?.message) }, usage, status: response.status, failure: `http_${response.status}` };
  return { value: { output: data.choices?.[0]?.message?.content ?? "", inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }, usage, status: response.status };
}

async function runAnthropic(model: string, text: string, temperature: number, signal: AbortSignal): Promise<RunOutcome> {
  const response = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal, headers: { "content-type": "application/json", "x-api-key": hostedKey("ANTHROPIC_API_KEY") ?? "", "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model, max_tokens: ANSWER_MAX_OUTPUT_TOKENS, temperature: Math.min(temperature, 1), messages: [{ role: "user", content: text }] }) });
  const data = await readJson<{ content?: Array<{ type: string; text?: string }>; usage?: { input_tokens?: number; output_tokens?: number }; error?: { message?: string } }>(response);
  const usage = anthropicUsage(data);
  if (!response.ok) return { value: { output: "", error: data.error?.message || "The model provider rejected the request." }, usage, status: response.status, failure: `http_${response.status}` };
  return { value: { output: (data.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join(""), inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }, usage, status: response.status };
}

/** Runs on the project's own connection. Every preset speaks the OpenAI chat format. The provider's error text is not shown: it can echo parts of the key. */
async function runOwn(own: ProjectLlm, model: string, text: string, temperature: number, signal: AbortSignal): Promise<RunOutcome> {
  const response = await customerFetch(chatUrl(own.baseUrl), { method: "POST", signal, redirect: "error", headers: { "content-type": "application/json", authorization: "Bearer " + own.apiKey }, body: JSON.stringify(buildOpenAiBody(model, [{ role: "user", content: text }], { temperature: isClaudeModel(model) ? undefined : temperature, maxOutputTokens: ANSWER_MAX_OUTPUT_TOKENS })) });
  const data = await readJson<{ choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } }>(response);
  const usage = openAiUsage(data);
  if (!response.ok) return { value: { output: "", error: ownKeyErrorMessage(response.status) }, usage, status: response.status, failure: `http_${response.status}` };
  return { value: { output: data.choices?.[0]?.message?.content ?? "", inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }, usage, status: response.status };
}

export async function POST(request: NextRequest) {
  let body: PlaygroundBody;
  try { body = await request.json() as PlaygroundBody; } catch { return Response.json({ error: "Invalid JSON body" }, { status: 422 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "Request body must be a JSON object" }, { status: 422 });
  if (!body.projectId || !body.prompt?.trim()) return Response.json({ error: "projectId and prompt are required" }, { status: 422 });
  if (body.prompt.length > MAX_PROMPT) return Response.json({ error: "The prompt is too long for the playground." }, { status: 422 });
  const access = await authorise(body.projectId, true);
  if (access.denied) return access.denied;
  const { own, convex } = access;
  const { projectId } = body;

  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(body.variables ?? {})) if (typeof value === "string") values[key] = value.slice(0, MAX_VALUE);
  const compiled = compilePrompt(body.prompt, values);
  if (compiled.missing.length) return Response.json({ error: `Fill in ${compiled.missing.map((name) => `{{${name}}}`).join(", ")} before running.`, missing: compiled.missing }, { status: 422 });

  const requested = body.models?.length ? body.models : [body.model || DEFAULT_OPENAI_MODEL];
  const models = [...new Set(requested.map((model) => String(model).trim()).filter((model) => /^[A-Za-z0-9._:/-]{1,80}$/.test(model)))].slice(0, MAX_PLAYGROUND_MODELS);
  if (!models.length) return Response.json({ error: "Pick at least one model." }, { status: 422 });
  const temperature = Number.isFinite(body.temperature) ? Math.min(Math.max(body.temperature as number, 0), 2) : 0.2;

  const keys = configured(own);
  const missingProvider = models.find((model) => !keys[providerFor(model)]);
  if (missingProvider) {
    const provider = providerFor(missingProvider);
    return Response.json({ error: `The ${PROVIDER_NAMES[provider]} connection is not set up on this server yet, so ${missingProvider} cannot run.`, code: "provider_not_configured", providers: keys }, { status: 503 });
  }

  const results: PlaygroundResult[] = await traceOperation("Playground", () => Promise.all(models.map(async (model) => {
    const startedAt = Date.now();
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    try {
      const ai = await startAi({ convex, projectId, own, daily: "prompts", calls: [{ model, input: [compiled.text], maxOutputTokens: ANSWER_MAX_OUTPUT_TOKENS }] });
      if (!ai.ok) return { model, output: "", latencyMs: 0, error: ai.error };
      const result = own
        ? await tracedProviderCall({ provider: own.provider, model, operation: "Playground", keySource: "project" }, () => runOwn(own, model, compiled.text, temperature, signal))
        : await ai.run(() => tracedProviderCall({ provider: providerFor(model), model, operation: "Playground" }, () => (providerFor(model) === "anthropic" ? runAnthropic : runOpenAi)(model, compiled.text, temperature, signal)), (reply) => !reply.error);
      return { model, latencyMs: Date.now() - startedAt, ...result };
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      return { model, output: "", latencyMs: Date.now() - startedAt, error: !own ? AI_DOWN_MESSAGE : timedOut ? "The model took longer than a minute to answer." : "The model provider could not be reached." };
    }
  })), { models: models.length });
  const first = results[0];
  return Response.json({ output: first?.output ?? "", model: first?.model, latencyMs: first?.latencyMs ?? 0, results, compiled: compiled.text });
}
