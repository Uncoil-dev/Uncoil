# Uncoil TypeScript SDK

See the exact step where your AI agent failed, and what the run cost.

Uncoil records each agent run as one trace: every model call, tool call, retry, failure and cost. It also ingests OpenTelemetry. Free plan available. Docs: [uncoil.dev/docs](https://www.uncoil.dev/docs). New to agent observability? Read the [complete guide](https://www.uncoil.dev/blog/ai-agent-observability-complete-guide).

[![A failed run in Uncoil, with the step that broke marked and its error beside it](https://raw.githubusercontent.com/Uncoil-dev/Uncoil/main/docs/images/readme-failed-run.png)](https://www.uncoil.dev/demo/project)

## Installation

```bash
npm install "@uncoil.dev/sdk"
# or
yarn add "@uncoil.dev/sdk"
```

Requires Node 18 or newer. CI runs the full test suite on Node 24 and checks that the built package loads on Node 18.

## Quickstart

1. Get an API key. The fastest way is to [sign in from the terminal](#sign-in-from-the-terminal), which saves the key to `.env.local` for you:

```bash
npx "@uncoil.dev/sdk" login
```

   When `UNCOIL_API_KEY` is not set in the environment, the client reads `UNCOIL_*` lines from `.env.local` and then `.env` in the current folder. Values already in the environment always win. `UNCOIL_CAPTURE_CONTENT` in those files is followed wherever the key comes from. Reading the files needs Node.js 20.16 or 22.3 and newer; on older versions, set the variables in the shell.

2. Or copy a key from the [API keys page](https://www.uncoil.dev/dashboard/api-keys) and set it as an environment variable:

```bash
# macOS / Linux
export UNCOIL_API_KEY=uncoil_sk_live_...
```

```powershell
# Windows PowerShell
$env:UNCOIL_API_KEY="uncoil_sk_live_..."
```

The SDK sends to the region your key belongs to, so you need no extra setting. Set `region` (or `UNCOIL_REGION`) only to pin a region; a key from the other region then records nothing. A wrong key, region or host never throws into your code: the client prints one warning (or calls `onError`), and your agent runs as usual.

3. Install the model library you call (`npm install openai` for this example). Call `init()` once at startup, wrap the function that runs your agent, and mark its tools. Save this as `agent.mjs` and run `node agent.mjs`:

```typescript
import OpenAI from "openai";
import { init, span, traceAgent } from "@uncoil.dev/sdk";

init(); // records every OpenAI and Anthropic call
const openai = new OpenAI();

const agent = traceAgent(async (question) => {
  const order = await span("find_order", () => "Order 1042: shipped", { type: "tool" });
  const reply = await openai.chat.completions.create({
    model: "gpt-6-luna",
    messages: [{ role: "user", content: `${question}\n${order}` }],
  });
  return reply.choices[0].message.content;
}, { name: "support-agent" });

console.log(await agent("Where is my order?"));
```

   The run shows up as one trace named `support-agent`, with the tool call and the model call as its steps. `init()` also records `@anthropic-ai/sdk`; see [Framework one-liners](#framework-one-liners) for LangChain, LangGraph and the Vercel AI SDK. Without `traceAgent`, each model call is a run of its own.

4. Run `npx "@uncoil.dev/sdk" doctor` to [check your setup](#setup-checker).

## Manual instrumentation

Record steps yourself with `traceAgent`, `llmCall` and `toolCall` when you call a model the SDK cannot patch, or want to log a step by hand:

```typescript
import { traceAgent, llmCall, toolCall } from '@uncoil.dev/sdk';

const agent = traceAgent(async (query: string) => {
  // LLM Call
  await llmCall({
    input: query,
    output: "Thinking...",
    modelId: "claude-sonnet-5-6",
    costUsd: 0.021,
    latencyMs: 3100
  });
  
  // Tool Use
  await toolCall({
    toolName: "web_search",
    input: { q: query },
    output: "Found results...",
    latencyMs: 1200
  });
  
  return "Final Answer";
}, { environment: "development", release: "quickstart" });
```

`llmCall`, `toolCall` and `decision` made inside a `traceAgent` function are sent with that agent's settings,
such as an `apiKey` passed to it. Outside one, they use `UNCOIL_API_KEY`
and each call is a run of its own, so make them inside `traceAgent` to see them together. A call on its own
counts as two steps toward your monthly limit: the call and the end of its run.

## Steps

Inside a `traceAgent` function, every step you record is linked to the step it ran in, so the trace graph
shows which step called which and how loops repeat. Use `span` for a block and `observe` for a function:

```ts
import { observe, span, traceAgent } from "@uncoil.dev/sdk";

const searchDocs = observe(async function searchDocs(query: string) {
  return search(query);
}, { type: "tool" });

export const answer = traceAgent(async (question: string) => {
  for (let turn = 0; turn < 5; turn++) {
    const reply = await span("think", () =>
      span("chat", async (step) => {
        const reply = await callModel(question);
        step.set({ model: "claude-sonnet-5-6", inputTokens: reply.usage.input, outputTokens: reply.usage.output });
        return reply;
      }, { type: "llm", input: question }),
    { type: "agent" });
    if (reply.done) return reply.text;
    await searchDocs(reply.query);
  }
});
```

`type` is one of `agent`, `llm`, `tool`, `retrieval` or `span`. Errors are recorded with their type and
message. Concurrent runs stay in separate traces (Node's AsyncLocalStorage), except for steps that runs put on
[a queue they share](#agents-that-share-a-job-queue). Inputs and outputs have obvious
secrets (bearer tokens, API keys, JWTs, `password=` values) removed and are capped at 10,000 characters.
A longer text keeps its start and its end, with a note in between that says how much was left out. A long prompt keeps its first
message and its newest ones. Avoid sending anything else you would not want stored.

### Agents that share a job queue

A queue that several agents use at once (Bottleneck, fastq, a p-queue with a low `concurrency`) can start the job of one
agent from the run of another, and its steps then land in the wrong run. Bind each job to the run that adds it:

```ts
import { AsyncResource } from "node:async_hooks";

await limiter.schedule(AsyncResource.bind(() => span("search", () => search(query), { type: "tool" })));
```

### Agents that stream

An agent written as an `async function*` stays one run until its stream ends, with every model call and tool inside it:

```ts
export const answer = traceAgent(async function* (question: string) {
  for await (const chunk of streamModel(question)) yield chunk;
});
```

If the reader stops early (`break`, or `return()` on the stream), the run ends as completed with what was sent so far and
`cancelled: true` in its metadata. A stream that is dropped without either never ends its run. Wrap the function that has the
`yield` in it: a function that only returns a generator or a bare `ReadableStream` made elsewhere ends its run at once.
`observe()` does not cover streams. Compile to ES2018 or newer, so the function is still an async generator when it runs.

An agent that returns a streamed web `Response`, such as a chat route in Next.js, stays one run until the body ends:

```ts
import { after } from "next/server";
import { flush, traceAgent } from "@uncoil.dev/sdk";

const chat = traceAgent(async function chat(request: Request) {
  return new Response(streamAnswer(await request.json()), { headers: { "Content-Type": "text/event-stream" } });
});

export async function POST(request: Request) {
  after(() => flush()); // on serverless: send the last steps once the answer has been streamed
  return chat(request);
}
```

The status, headers and bytes stay the same, and each chunk is passed on as it arrives. The run's output is the type and
size of the body, or its text with `UNCOIL_CAPTURE_ALL_TEXT=true`. An error in the stream fails the run. When the reader leaves,
the agent's stream is cancelled and the run ends as completed with `cancelled: true`. A stream that nobody reads or cancels
never ends its run.

A route that calls `await flush()` before it returns the stream works too: the end of the answer then waits until the last
steps are sent, for up to 2 seconds. The text itself is not delayed. With `after()` the reader never waits.

A response that is not a stream ends its run at once: text, HTML, JSON, bytes, a `Blob`, a form or no body. In Bun these, apart
from JSON and an empty body, end their run when the body has been read. A body passed on from `fetch` counts as a stream when
its type is an event stream or JSON lines.

### Mark a returned failure as failed

A run counts as failed when an error leaves the traced function. If your agent catches its errors and returns them, say
what a failed result looks like with `failedWhen`:

```ts
const agent = traceAgent(refundOrder, {
  failedWhen: (result) => result.status === "failed" && (result.error || true),
});
```

Return `true`, a reason or an `Error` for a failure, and anything falsy for a good result. An empty reason counts as good,
which is why the example ends with `|| true`. Your caller gets the same result as before, and the run shows both the result
and the reason. Streamed answers are not checked: throw in the stream instead.

### Stop runaway loops

Pass `maxSteps` to `traceAgent` to cap how many steps one run may start (nested steps count). When the
next step would go over, the SDK records a `loop_aborted` step with the reason, then throws a
`StepLimitError` that fails the run, so the trace shows why it stopped. It is off unless you set it.

```ts
import { span, traceAgent, StepLimitError } from "@uncoil.dev/sdk";

const agent = traceAgent(async () => {
  while (true) await span("think", () => callModel());
}, { maxSteps: 50 });

try { await agent(); } catch (error) { if (!(error instanceof StepLimitError)) throw error; }
```

### Spend Guard: cost cap, loop stop, kill switch

Pass `guard` to `traceAgent` and every step, wrapped model call and wrapped tool call in the run is checked
in your code *before* it runs. The model never decides whether to stop. Model and tool steps reported by the OpenAI Agents, LangGraph, Mastra and Claude Agent integrations count too. LangGraph and Claude Agent runs are stopped on their own (for Claude, pass the hooks as shown under [Provider integrations](#provider-integrations)). OpenAI Agents and Mastra runs need one more line from you, because they ignore errors from tracing code. A run that finished anyway keeps its answer, unless another agent in the same run was stopped.

For Mastra, set `mastraGuard` on each agent. It aborts the next model call and skips the next tool call:

```ts
import { mastraGuard } from "@uncoil.dev/sdk";

const support = new Agent({ /* your settings */ defaultOptions: mastraGuard });
// or for one call: agent.generate(question, { ...mastraGuard(), maxSteps: 20 })
```

Your own `abortSignal` or `hooks` in a call replace the ones from `mastraGuard`. Tools the model calls together in one turn
can all run before the limit is seen.

Dollar caps on Mastra and Claude agents need `calculateCost` on the exporter or on `UncoilClaudeAgent`. Claude reports the
full output token count of a turn only with `includePartialMessages: true`; its own `maxBudgetUsd` option is a good second cap.
A Claude turn counts once your code reads it from `watch()`, so a slow reader can miss a cost or token cap. After a failed
tool Claude starts one more model turn, and the run ends at the next tool call.

The OpenAI Agents SDK ignores errors from tracing processors, so give it the guard's signal. Without it a limit is
recorded and a warning printed, but the run goes on and returns its answer:

```ts
import { currentGuard, traceAgent } from "@uncoil.dev/sdk";

const support = traceAgent(
  async (question: string) => (await run(agent, question, { signal: currentGuard()?.signal })).finalOutput,
  { guard: "safe" },
);
```

With `traceIncludeSensitiveData: false` that SDK leaves out inputs, and in most versions token usage, so the loop stop,
`maxCostUsd` and `maxTokens` do not work there; step and time limits do. Its runs also end at 10 turns by default,
usually before the loop stop acts: set `loop: { maxToolRepeats: 3 }` or raise `maxTurns`.

If you just want sensible limits, pass `guard: "safe"`: it stops a run at $5 of spend, 100 steps or 3 identical repeats in a row, with no remote kill switch. Pass a policy object to set your own values.

- **Cost cap:** `maxCostUsd`, `maxTokens`, `maxSteps` and `maxDurationMs`. Before each step the guard
  reserves the cost of the most expensive model call so far (or your `estimateCostUsd`) and counts calls still in flight.
  A call that costs more than any before it can still take the run past the cap, and so can the first calls of a
  run when they start together, because there is nothing to reserve from yet. Set `estimateCostUsd` to close that gap. Dollar costs come from `calculateCost` on the wrappers or `step.set({ costUsd })`.
- **Per-user and per-session caps:** `maxCostPerUserUsd` (rolling `userWindowMs`, 24 hours by default) and
  `maxCostPerSessionUsd` stop new steps once the client's `endUserId` or `sessionId` has spent that much across
  runs in this process (reason `user_cap` or `session_cap`). Runs without that id are not limited. Call
  `resetGuardSpend()` to forget the tracked spend, for example between tests.
- **Loop stop:** trips when the same action keeps giving the same result (three times by default), when the
  run cycles through the same two to four steps, or when it keeps hitting the same error. Ids, timestamps and
  long numbers are ignored when comparing, so near-identical calls count as repeats. A tool call
  that repeats with model calls in between gets one printed warning after 10 repeats and the run goes on, because an agent
  can be waiting for a job. To stop such runs, set `loop: { maxToolRepeats: 20 }`. That count compares the complete input and result, so different records never match. The OpenAI Agents SDK reports a tool's input late, so there the repeat after the
  limit still runs and the next model call is stopped.
- **Kill switch:** `killRun(runId)`, `killAgent(name)` or `killAll()` stop runs at once and cancel wrapped
  model calls in flight. A killed agent refuses new runs until you call `resumeAgent(name)` or `resumeAll()`.

- **Remote kill switch:** add `remoteKillSwitch: true` to obey the kill switch on your Uncoil project. Flip it
  for one run, one agent or the whole project with `POST /api/guard/halts` (body `{ "scope": "agent",
  "target": "planner", "reason": "..." }`, your API key as the bearer token) and clear it with `DELETE` on the
  same address. Guarded runs check before they start and every 2 seconds (`refreshMs`); a halt stays on until
  it is cleared, so stopped agents do not restart on their own. If the switch cannot be reached for 10 seconds
  (`maxStaleMs`), or at the start of a run, the run stops. Trouble sending traces never stops a run.
  From a terminal: `npx "@uncoil.dev/sdk" kill --agent planner --reason "runaway"` turns it on (or `--run <id>`,
  `--project`), and `npx "@uncoil.dev/sdk" resume --agent planner` clears it. Turning it on is part of Pro and
  Team; clearing works on every plan.

- **Project cost cap (Pro and Team):** `npx "@uncoil.dev/sdk" guard set-cap 5` sets a cost cap per run for the
  whole project (`guard set-cap off` removes it; over HTTP it is `PUT /api/guard/cap` with `{ "maxCostUsd": 5 }`).
  Runs with `remoteKillSwitch` on fetch it with the kill switch check and apply the lower of it and their own
  `maxCostUsd`. If the cap cannot be fetched, the last cap seen (or your own) stays in force.

If a check itself fails, the run stops (fail closed). A stopped run throws `GuardStopError`. The error carries `reason`, `primitive`, `limit`, `observed`, `scope` and `failedClosed`,
and its message names the limit, the value reached, what was spent and links to the docs. Its `receipt`
says which limit tripped, the limit against the value seen, the last steps, what was spent, and the last
state you saved with `currentGuard()?.checkpoint(state)`. The same receipt is added to the trace as a `guard_stop` step.

To try limits on production traffic first, add `dryRun: true`. The guard never throws or aborts: the first time a limit would have stopped a run, it adds one `guard_stop` step with `dry_run: true`, calls `onStop` and logs one line, and the run carries on.

```ts
import { traceAgent, killAgent, GuardStopError } from "@uncoil.dev/sdk";

const agent = traceAgent(runPlanner, {
  name: "planner",
  guard: { maxCostUsd: 2, maxDurationMs: 10 * 60_000, loop: { maxRepeats: 3 }, remoteKillSwitch: true },
});

try { await agent(task); } catch (error) {
  if (error instanceof GuardStopError) console.log(error.receipt.primitive, error.receipt.message);
  else throw error;
}
// From anywhere in the same process: killAgent("planner");
```

### Spend caps shared across servers

The Spend Guard counts spend inside one process. To hold a cap across every server or serverless instance,
call models through `client.orchestrate({ policy, model, call })` with `enforcementMode: "enforce"`. Before
each call it asks Uncoil once, and the shared counters on the server check `maxCostPerRun`, `maxCostPerDay`
and `maxCostPerUserPerDay`. The per-user cap applies to the `endUserId` passed to `orchestrate`, or the
client's `endUserId`; calls without one are not limited per user. A refused call throws `CostCeilingError`
with `reason` set to `cost_ceiling`, `daily_cost_ceiling` or `user_cap`, and a blocked step is added to the
trace. If the project has its own cap too, the lower one applies.

Caps count what `calculateCost` returns, so pass it: a call without it counts as $0, and so does a call that
fails or times out. Once spend reaches a cap, the next call is refused. A call already running can go past it, and
calls started at the same moment can all pass the check, so set the cap below the most you can afford to lose. If
Uncoil cannot be reached, calls go ahead until this client alone has spent the cap in your policy. A server that hangs
adds up to 5 seconds before each call and 5 after it.

Two warnings tell you when the shared count is off, each once per client: `cost_check_failed` when a check got no
answer, and `cost_record_failed` when the cost of a finished call may not have been counted. In our load test every cost was
counted with 100 calls finishing at the same moment in one project; with 200, about 4 in 10 were lost.

Only calls made through `orchestrate` use these caps. Calls through `wrapOpenAI`, `wrapAnthropic` and `init()` do not;
the Spend Guard checks those. A cap set only on the project is checked only when the policy in your code also lists a
cap that applies to the call, so put the caps in the policy.

## Features

- **traceAgent Wrapper:** Automatically captures run lifecycle and errors.
- **Granular Spans:** Manually record LLMs, tools, and custom decisions.
- **Environment Aware:** Automatically picks up API keys from `process.env`.
- **Lightweight:** Minimal dependencies. Runs on Node.js (it uses async context to keep concurrent runs apart), so use the Node.js runtime rather than the edge runtime.
- **Session context:** Add `sessionId`, `endUserId`, `environment`, `release`, and `tags` to connect related traces. A span accepts up to 20 tags of up to 64 characters each; the SDK keeps the first 20, cuts longer tags to 64 characters and warns once (`bad_tags`), so spans are still sent. Set `metadata` on the client (for example `{ service: "checkout", customer_tier: "pro" }`) to add the same keys to every span; metadata on a span wins for the same key.
- **Automatic release:** When `release` is not set, the client uses `UNCOIL_RELEASE`, then the commit variable of the deploy platform (Vercel, Railway, Render, Netlify, Cloudflare Pages, GitHub Actions, GitLab CI), then the short commit of the local git checkout. The local lookup runs once in Node, times out quickly and is skipped when git is missing or in edge and browser runtimes. It needs Node 20.16+ or 22.3+ (`process.getBuiltinModule`); on older Node it is skipped and the release stays empty.

## Feedback and evaluation scores

Set `UNCOIL_PROJECT_ID` or pass `projectId` to the client. Read the trace ID with `currentRunId()` inside the traced function. Return it to your app so you can attach feedback or scores later.

```typescript
import { UncoilClient, currentRunId, traceAgent } from "@uncoil.dev/sdk";

const answer = traceAgent(async (question: string) => {
  const reply = await callModel(question);
  return { reply, runId: currentRunId() };
});

const client = new UncoilClient({ apiKey: process.env.UNCOIL_API_KEY, projectId: "your-project-id" });
const { runId } = await answer("How do I reset my password?");
client.feedback(runId, true, { kind: "thumb", comment: "Helpful answer" });
client.score(runId, "answer_quality", 0.92, { dataType: "numeric" });
```

For a pass/fail check, call `client.score(runId, "policy_match", actual === expected)`. The SDK infers boolean, numeric and text scores. Set `dataType` explicitly for categories. Use `feedback` for customer ratings.

If the API rejects a request, `onError` receives `score_failed` or `feedback_failed` with the HTTP status once per error type. The agent keeps running. Non-finite numbers trigger `bad_score_value` before sending.

## Evals in CI

`Eval` runs your agent over a list of test cases, scores each answer from 0 to 1, records each case as a run in Uncoil, and fails the process (exit code 1) when too few cases pass or a case that passed before now fails.

```typescript
// evals/support.eval.ts
import { Eval, exactMatch, includes } from "@uncoil.dev/sdk";

await Eval("support answers", {
  data: [
    { name: "refund window", input: "How long do I have to ask for a refund?", expected: "30 days" },
    { name: "reset password", input: "How do I reset my password?", expected: "Settings" },
  ],
  task: (question) => answerQuestion(question),
  scores: [includes, ({ output }) => String(output).length < 600],
  minPassRate: 0.9, // fail under 90% (default: every case must pass)
  baseline: "eval-main.json", // a case that passed on main and fails now fails the build
  out: "eval-results.json",
});
```

A case passes when every score is at least `threshold` (default 1). A task that throws counts as a failed case with its error message. `exactMatch` and `includes` are built in; any function returning a number or a boolean is a scorer. Pass `trace: false` to skip recording runs.

In GitHub Actions, run the eval as a step; the step fails when the eval fails:

```yaml
- run: npx tsx evals/support.eval.ts
  env:
    UNCOIL_API_KEY: ${{ secrets.UNCOIL_API_KEY }}
```

## Overhead

Recording a step adds about 0.02 ms on a laptop-class machine (10,000 steps, instant transport), and a dead network never blocks your code: sends happen in the background and are dropped when too many are waiting. A test keeps this under 0.2 ms per step.

## Prompt deployment

Resolve a deployed prompt without shipping a new application build:

```typescript
const deployed = await client.getPrompt("support-agent", "production");
await client.ingest({ spanType: "llm_call", input: question, output, promptVersionId: deployed.version.id });
```

Prompt responses are cached for 60 seconds by default. Pass `{ cacheTtlMs: 0, fallback }` for development or guaranteed-availability behavior.

## Exports not covered above

| Name | What it is |
| --- | --- |
| `SpendGuard`, `SAFE_GUARD` | The guard class behind `guard` options, and the ready-made safe preset. |
| `fingerprint` | Stable hash of a call's name and arguments, used by the repeated-call rule. |
| `UncoilError` | Error the SDK reports through `onError`; `code` and `hint` say how to fix it. |
| `CostCeilingError` | Thrown when a per-run or daily cost ceiling stops a call. |
| `UNCOIL_REGION_HOSTS` | Ingest host for each data region (`eu`, `us`). |
| `currentTraceContext()`, `currentSpanId()` | Read the run and step in progress, for correlating logs. |
| `defaultClient()`, `uninit()` | The shared client created by `init()`, and a way to turn it off again. |
| `integrationPayload()` | Trim and clean a value the way built-in integrations do before sending. |
| `buildRedactor()` | Build the `redact` clean-up function from `RedactionOptions`. |
| `sampleBucket()` | The stable 0 to 1 number behind the per-run `sampleRate` decision. |
| `Step` | The step handle passed to `step()` callbacks. |
| `formatEval()` | Format an eval report as the PASS or FAIL summary `Eval` prints. |
| `formatReport()`, `maskKey()` | Format a doctor report, and show an API key as a safe fragment. |
| `MAX_PAYLOAD_CHARS`, `MAX_STACK_TRACE_CHARS`, `MAX_IN_FLIGHT_SPANS` | Size limits: payload text, stack traces, spans kept in flight per client. |

## License

MIT

## Provider integrations

Wrap an existing client once. Its normal calls, typed results, streaming chunks and errors keep working.
Provider packages are optional; install the providers you use. Node.js is required (async context propagation).

```ts
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { wrapOpenAI, wrapAnthropic, UncoilLangGraphHandler, UncoilTracingProcessor, UncoilClaudeAgent, traceAgent } from "@uncoil.dev/sdk";
import { addTraceProcessor } from "@openai/agents";
import { query } from "@anthropic-ai/claude-agent-sdk";

const openai = wrapOpenAI(new OpenAI());
const anthropic = wrapAnthropic(new Anthropic());
// Existing calls now record model, input/output, latency, tokens, TTFT and provider errors.
const reply = await openai.responses.create({ model: process.env.OPENAI_MODEL!, input: "Hello" });
const stream = await anthropic.messages.create({
  model: process.env.ANTHROPIC_MODEL!, max_tokens: 100,
  messages: [{ role: "user", content: "Hello" }], stream: true,
});
for await (const event of stream) { /* existing handling */ }

// For LangGraph, pass one reusable handler in the graph invocation config.
await graph.invoke(input, { callbacks: [new UncoilLangGraphHandler()] });

// For the OpenAI Agents SDK (@openai/agents), register one tracing processor. Inside `traceAgent`, its steps join that run.
addTraceProcessor(new UncoilTracingProcessor());

// For the Claude Agent SDK (@anthropic-ai/claude-agent-sdk), add the hooks and wrap the message stream (one instance per query).
const claudeAgent = new UncoilClaudeAgent({ name: "my-agent" });
for await (const message of claudeAgent.watch(query({ prompt: "Hello", options: { hooks: claudeAgent.hooks() as any } }), "Hello")) {
  /* existing handling */
}
```

For Mastra, add the exporter to the observability config. Agent runs, workflow steps, model calls and tool calls
arrive as one trace; Mastra's internal chunk and processor spans are folded into their parent.

```ts
import { Mastra } from "@mastra/core";
import { Observability } from "@mastra/observability";
import { UncoilMastraExporter } from "@uncoil.dev/sdk";

export const mastra = new Mastra({
  observability: new Observability({
    configs: { default: { serviceName: "my-app", exporters: [new UncoilMastraExporter()] } },
  }),
});
```

Use `UNCOIL_API_KEY` and the existing region/host configuration. Pass `{ client }` for a custom
`UncoilClient`. Calls inside `traceAgent`/`span` inherit the current run and parent; standalone provider
calls get a completed root, so unrelated requests never share an `unknown` run. LangGraph callbacks
record graph/node/tool/retriever/model parent relationships; retriever steps keep the query and the documents found. A model call, `span` or
`toolCall` that your own code makes inside a node is recorded under that node. Use either framework model callbacks or a wrapped
provider for each model call to avoid recording that call twice. The OpenAI Agents processor records each trace as one run, named after the trace or, without a workflow name, its first agent, with agent, function-tool, handoff and model-call steps and token usage; failed spans keep their error message and its cause, and a trace is a failed run when an agent run failed and none started after it worked. With `traceIncludeSensitiveData: false` the cause is left out. The trace's `groupId` becomes the session, and `user_id` or `end_user_id` in its metadata becomes the user.

Supported APIs: OpenAI `chat.completions.create`, `responses.create`, their `.parse()` and `.stream()` helpers, and
`chat.completions.runTools` with one step for each model call it makes (record the tools yourself with `span` or `observe`);
Anthropic `messages.create`, `messages.parse`, `messages.stream` and their beta versions, and
`beta.messages.toolRunner` and `beta.messages.thread` with one step for each model call they make. A client made
with `withOptions()` is recorded like the client it came from. Async iteration and
helper event/final-result APIs are observed. OpenAI `.withResponse()` retains headers/request IDs;
`.asResponse()` remains unparsed and records request timing only. `.tee()` and `.toReadableStream()` are observed as they are read.

Uncoil asks for the token counts of a streamed chat call (`stream_options.include_usage`) unless you set that option yourself.
OpenAI then sends one extra last chunk with an empty `choices` list. Uncoil reads that chunk and takes it out of your stream, so your
code gets the same chunks as without Uncoil. If you want the counts too, set `stream_options: { include_usage: true }` and the chunk
is passed on. With `include_usage: false` nothing is asked for and the call is recorded without tokens. If a provider refuses
`stream_options`, the call is sent once more exactly as you wrote it and recorded without tokens.
Cancel/abort records partial output once; telemetry failure never replaces the provider's result or error.

Payloads use the SDK's existing redaction and size caps. Disable capture with
`{ captureInput: false, captureOutput: false }`. Provider usage is stored exactly as returned, including
cache breakdown in metadata. The SDK sends no cost by default (`metadata.costKnown=false`); Uncoil then
prices well-known models from public list prices or your project's saved prices when the span arrives, and
leaves unknown models at zero. Supply `calculateCost({provider, model, inputTokens, outputTokens, usage})`
using your own current rate card to record your exact USD cost, which is never changed. Missing provider usage remains unknown, not an
estimated token count. None of these wrappers publishes your key or changes provider billing.

Anthropic total input tokens include uncached input plus cache reads and cache writes, also through
LangChain or the Claude Agent SDK; the original
usage breakdown remains in metadata for rate-card calculations. See the [provider’s token breakdown](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).

## Framework one-liners

Quickest start: call `init()` once at startup and every OpenAI and Anthropic call is traced, with no client wrapping (`UNCOIL_API_KEY` is read from the environment).

```ts
import { init } from "@uncoil.dev/sdk";
init();
```

`init()` patches the installed `openai` and `@anthropic-ai/sdk`, both the CommonJS and ES-module builds. In an ES module on Node before 20.19, use `await init().ready;` instead, or a call made right after it is missed.

`init()` cannot reach packages that a bundler put inside your app, and prints a warning when it was bundled. Next.js bundles them by default, so list them in `next.config.ts`:

```ts
const nextConfig = {
  serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"],
};
export default nextConfig;
```

With another bundler, mark the same packages as external. Or wrap your client with `wrapOpenAI` or `wrapAnthropic`, which works in every bundle. An ES module bundle made by esbuild (`--format=esm`) stops at the start with `Dynamic require of "node:async_hooks" is not supported`, unless it defines `require`: add `--banner:js="import{createRequire}from'module';const require=createRequire(import.meta.url);"`, or use `--format=cjs`. Call the function that `init()` returns to switch it off. Use it or the per-framework options below for the same calls, not both. The LangChain handler and the OpenAI Agents processor (`@openai/agents` 0.4 and later) are exceptions: with `init()` on as well, each model call is still recorded once. LangChain / LangGraph need `callbacks: [new UncoilLangGraphHandler()]`, and the Vercel AI SDK needs the middleware shown here.

```ts
import { wrapLanguageModel } from "ai";
import { uncoilMiddleware, traceTools } from "@uncoil.dev/sdk";

const model = wrapLanguageModel({ model: openai("gpt-6-luna"), middleware: uncoilMiddleware() }); // Vercel AI SDK
const tools = traceTools({ searchDocs, sendEmail });   // any functions or { execute } tool objects
```

`init`, `uncoilMiddleware`, `traceTools`, `wrapOpenAI`, `wrapAnthropic`, `wrapGoogleGenAI`, `new UncoilLangGraphHandler`, `new UncoilTracingProcessor` and `new UncoilClaudeAgent` all take the same options object (`client`, `name`, `captureInput`, `captureOutput`, `calculateCost`), for example `uncoilMiddleware({ captureInput: false })`. The `IntegrationOptions` type is exported.

OpenAI (`wrapOpenAI`), Anthropic (`wrapAnthropic`) and LangGraph (`UncoilLangGraphHandler`) work as before.

For the Google Gen AI SDK (`@google/genai`), wrap the client once. `models.generateContent` and `models.generateContentStream` are then traced with model, input, output, latency, tokens (reasoning tokens count as output), tool calls and errors, and everything else on the client is untouched. Calls through `ai.chats` are not recorded, and the SDK warns once when you use it. When the library runs your tools itself (tools with `callTool`, such as MCP), the step has the tokens of the last request only. `init()` does not patch it, so there is no double recording:

```ts
import { GoogleGenAI } from "@google/genai";
import { wrapGoogleGenAI } from "@uncoil.dev/sdk";

const ai = wrapGoogleGenAI(new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }));
const reply = await ai.models.generateContent({ model: "gemini-3.8-flash", contents: "Hello" });
```

Copy-paste starters live in [`templates/`](https://github.com/Uncoil-dev/Uncoil/tree/main/packages/ts-sdk/templates).

## Sampling, redaction and clearer errors

```ts
import { UncoilClient } from "@uncoil.dev/sdk";

const uncoil = new UncoilClient({
  sampleRate: 0.1,                 // record about 1 in 10 runs; each run is kept or dropped whole
  redact: { patterns: [/ACME-\d{6}/] },   // emails, phones and card numbers are masked by default; add your own patterns
  onError: (error) => log(error.message),            // problems come with a plain-language fix (error.hint)
});
```

### See why traces are missing

Set `UNCOIL_DEBUG=1` (or pass `debug: true`) to print one `Uncoil debug:` line to stderr for each span that is sent, dropped by sampling or a full queue, and each HTTP status the ingest endpoint returns. Span content is never printed. `debug: false` overrides the variable.

### Keep message content out
### Turn tracing off

Set `UNCOIL_DISABLED=1` (also `true`, `yes` or `on`, any case) in staging, unit tests or CI to make the client a no-op. Your code still runs, but nothing is sent to Uncoil and no warnings are printed, even without an API key. Any other value, or no value, leaves tracing on.

```ts
import { UncoilClient } from "@uncoil.dev/sdk";

const client = new UncoilClient({ enabled: false });
```

An explicit option wins over the environment variable, so `enabled: true` turns tracing on even when `UNCOIL_DISABLED` is set. The variable is read when the client is created.

## Keep message content out

Set `UNCOIL_CAPTURE_CONTENT=false` (also `0`, `no` or `off`, any case) to record runs without any message text. Names, timings, token counts, cost, status, the error type and a safe error code are still sent; prompts, answers, tool inputs and outputs, error messages and feedback or score comments, stack traces and text score values are not. Metadata you attach yourself is still sent. Any other value, or no value, captures as before. The line can also be in `.env.local` or `.env`, wherever the key is set. (Reading those files needs Node.js 20.16 or later.)

The `import` command follows the switch too: rows are sent without their text, and an OTLP file is refused, because it is sent as it is.

Some text is not sent unless you turn it on with `UNCOIL_CAPTURE_ALL_TEXT=true` (or `captureAllText: true`):

- the arguments of a function wrapped with `traceAgent`, and the text a wrapped function streams. The trace shows `[stream, 12 parts]` or the type and size instead, and only the type of an error that breaks the stream.
- the prompts, tool inputs, error causes, session and user ids that the OpenAI Agents SDK adds after a step has started.
- the prompts and answers of model calls that SDK 0.8.1 and older did not record, such as `chat.completions.runTools`, the Anthropic tool runner, and a stream that you read with `tee()` or `toReadableStream()`.
- the arguments of the tool calls in a streamed reply of the OpenAI Responses API. The names of the tools are shown.

Model, tokens, cost, time and status are always recorded. Prompts and answers of other model calls, tool inputs and results, and what an agent returns are sent as before. `captureContent: false` wins over this setting.

Images in prompts are not sent unless you turn it on: the trace shows a short note where the image was. The SDK recognizes PNG, JPEG, GIF, WebP, AVIF, HEIC, TIFF and BMP data, `data:image` addresses and parts marked as an image. It cannot recognize an image that your own code cut into separate streamed pieces or encoded in another way, and `uncoil import` sends the file you give it as it is. Set `UNCOIL_CAPTURE_IMAGES=true` (or `captureImages: true`) to see them in the trace viewer. Inline images (OpenAI `image_url`, Anthropic `image` and Gemini `inlineData` parts) are then sent as attachments, up to 4 per step and 150 KB each; larger ones are left out and only their size is recorded. The SDK's text redaction cannot clean pixels. With content capture off no images are sent.

```ts
import { UncoilClient } from "@uncoil.dev/sdk";

const client = new UncoilClient({ captureContent: false }); // overrides the environment variable
```

The variable is read when the client is created. `init({ captureContent: false })` does the same for everything the SDK sends in this process, also for clients that say otherwise and for `traceAgent`. It stays off until `init({ captureContent: true })`. A failed step keeps a short reason in `metadata.errorCode`, whether capture is on or off: the HTTP status (such as `429`) or a Node-style code (such as `ECONNRESET`). Nothing else from the error is copied. Spans sent this way carry `contentRecorded: false` in their metadata. The run page labels their input and output "Content not recorded".

### Short scripts and serverless functions

Spans are sent in the background so tracing never slows your app down. A serverless function or short script can end before those sends finish, which drops the last spans of a run. Wait for them before returning:

```ts
import { flush } from "@uncoil.dev/sdk";

export async function POST(request: Request) {
  const answer = await runAgent(await request.json());
  await flush(); // waits for every pending span, up to 10 seconds by default
  return Response.json(answer);
}
```

`flush(timeoutMs)` resolves to `true` once every pending span has finished sending, or `false` if some are still in flight when the timeout (10 seconds by default) passes. A single client has the same method: `await uncoil.flush()`. In Node.js the SDK also flushes when the process runs out of work to do, so a plain script needs no call at all. In Node.js 20.16 and later, a script that calls `process.exit()` or stops on an uncaught error sends its last spans too: the exit waits until they are sent, for up to 2 seconds. That covers spans, not feedback or scores. A process stopped by a signal, such as Ctrl+C, does not wait. Call `flush()` yourself when you need longer than 2 seconds, and pass `flushOnExit: false` to turn all of this off.

The SDK does not write your spans to disk. When Uncoil cannot be reached, unsent spans wait in memory (up to 5,000, or about 32 million characters of text) and are tried again for up to 10 minutes, with pauses that grow to 30 seconds. Your agent does not wait for this, a script that ends waits a few seconds at most for the next try, and `flush()` with its default timeout does not wait for the next try. A longer timeout does, for up to a minute without an answer. Spans that Uncoil has not received when the process ends or is killed, or after those 10 minutes, are lost. To keep them (Node.js 20.16 and later), set `UNCOIL_SPOOL=on` or pass `spool: true`: each span is then first written to a file under `~/.uncoil/spool`, and the next start of your app sends what was left. That file holds prompts and answers as plain text, readable only by the user your app runs as. It is deleted once Uncoil has every span. Files older than 7 days are deleted the next time an app with this setting on starts, and each file stops growing at 10 MB. `UNCOIL_SPOOL_DIR` picks another folder, and `spool: "/path"` turns it on in that folder. To stop, remove the setting and delete the folder. Where the disk is read-only, such as most serverless hosts, the SDK simply skips it.

With patterns or a function of your own, a text over 10,000 characters keeps only its start, not its newest messages. A value across a cut could otherwise escape your rule, and a slow pattern could hold up your app.

Spans that report an error are kept even when their run was not sampled (`keepErrors: false` turns that off). Common secrets such as bearer tokens, API keys of the big providers and `password=` values are removed, and emails, phone numbers and card numbers are masked before steps, feedback and scores leave your app. To send them as they are, set `redact: { pii: false }`. Metadata you attach yourself and files you send with `import` are not masked.

When a run goes over your plan's spans per minute, the rest wait in memory (up to 5,000) and are sent when the minute is over; `onError` gets one `rate_limited` error. `flush()` returns `false` at once when that pause is longer than its timeout, and a script that ends does not wait for it: those spans are lost unless `UNCOIL_SPOOL=on` keeps them for the next start.

When a project reaches its monthly or daily plan limit, `onError` gets a `plan_limit_reached` or `daily_limit_reached` error that says when data is saved again and links to the plans page. A lower `sampleRate` does not lift a plan limit.

A custom `host` that uses plain `http://` (other than `localhost`, `127.0.0.1` or `::1`) reports an `insecure_host` error once, because the API key would travel unencrypted. The client keeps working.

A plain `402` response is reported as `plan_limit`: your plan's limit was reached and new spans are not recorded until you upgrade on the billing page or the limit resets.

When a run wrapped in `traceAgent` fails, the SDK prints one line with the step that failed and a link to the run, for example `Uncoil: run failed at step "search_docs" -> https://eu.cloud.uncoil.dev/dashboard/<project>/tracing/<run>`. The link needs the project id (`projectId` or `UNCOIL_PROJECT_ID`, which `login` saves); without it the line shows the run id instead. In an interactive terminal a passing run prints `Uncoil: run done -> <same link>` too (only when the project id is known); set `UNCOIL_RUN_LINKS=0` to silence that line only. Both lines are off when `NODE_ENV` or `environment` is `"production"`; set `failureLinks: false` (or `true`) to choose yourself.

### Sign in from the terminal

```bash
npx "@uncoil.dev/sdk" login
```

Opens your browser so you can sign in (or create a free account), pick or create a project, and confirm the code shown in your terminal. The key is then saved to `.env.local` as `UNCOIL_API_KEY`, with `UNCOIL_PROJECT_ID` next to it. In a git repo the file is added to `.gitignore` if it is not already ignored. The key travels encrypted to your machine and is never printed. Options: `--region eu|us`, `--new <name>` (create a project with this name), `--no-browser` (only print the address and code), `--env-file <path>` and `--json`. With `--json`, progress lines go to stderr and stdout holds only the final result: `{"ok": true, "message", "projectId", "projectName", "envFile"}`, or the shared error object on failure. Picking an existing project adds a key for this computer, and the project's other keys keep working. If connecting fails, the browser page says what went wrong with a short code to quote to support, and nothing is changed; the terminal keeps waiting through brief server errors and reports a lasting one instead of timing out. The client reads `.env.local` (then `.env`) from the current folder when `UNCOIL_API_KEY` is not set in the environment.

`npx "@uncoil.dev/sdk" <command>` runs the package's CLI directly. Once the package is installed, the same CLI is also available as `uncoil` and `uncoil-doctor`.

`npx "@uncoil.dev/sdk" doctor` also reads `.env.local`/`.env`, and tells you which project traces will land in (`Traces will land in: <name>`). It fails if `UNCOIL_PROJECT_ID` points at a different project than the key. Its last check passes only when a run from your own agent that ended in the last hour has arrived, recorded as one run with its tools (a server from before this check can only say that the run arrived, and `doctor` tells you so). Setup checks, test traces and runs made from another folder do not count, and it exits 1 until your agent's run is there. The SDK keeps the ids of its recent runs in `~/.uncoil/runs` for this (ids only, never prompts or answers, and nothing when `spool: false` or `UNCOIL_SPOOL=off` is set). `doctor` sends them to Uncoil when you run it. If your agent runs in a container, on a server, in another folder, with those notes off or on Node.js before 20.16, pass the name of its run with `--agent "support-agent"`.
`npx "@uncoil.dev/sdk" rerun <runId> ./agent.ts:refundAgent` checks a fix: it calls your agent with the request of the failed run and says whether the call that failed gets through now, with the same input. No test file or dataset is needed. Your agent's real tools are called, so it asks first; `--yes` skips the question. Name an exported function, best the one wrapped in `traceAgent`. When the run kept no request (`captureAllText` is off by default), it offers the newest message in the first model call, and `--newest-message` takes that one without asking. Pass another with `--input`: plain text, or a JSON list of the function's arguments. A request changed by your own `redact` replacement text can't be recognised, so read the call it shows. It loads `.env.local` and `.env` (Node 20.12 or later), exits 1 unless a call of the same step went through with the same input, and the new run shows up in Uncoil. When the input changed, or was not recorded in full in either run, the result is "Not proven", because the tool may have acted on something else. A fix that changes the input on purpose ends there too, so read the two inputs it prints. A call whose answer still holds the error of the failed run is "Not proven" too, when your settings let Uncoil record answers. A step that is a model call is compared by name only. "Passed" shows that the error is gone, not that the result is right: a fix that puts a made-up value in place of the error passes as well. So the command prints what the step and your agent answered. Read both, or save the run to a test set with the right answer as its expected answer. It does not check what your tools did outside Uncoil. One good run can be luck when a model decides the steps, so repeat it before you call the bug fixed.

`npx "@uncoil.dev/sdk" rerun --set "Refund checks" ./agent.ts:refundAgent` runs your agent once for every row of a saved test set, one after the other, and asks once for the whole set. A row added from a failed run passes when the step that failed gets through with the same input. Any other row passes when no step fails, apart from an error that a retry made up for. A row whose run is no longer stored passes only with a matching expected answer; without one it is "Not proven". When a row has an expected answer, what your function returns has to match it too: letter case and spacing don't count, so leave the expected answer empty when a model words it freely. A row without an expected answer is only checked for errors, and the last line says how many of those passed. It exits 1 unless every row passed, so it can stop a CI job. A row with hidden or cut text is not run and counts as not passed. An API key can't read a restricted set.

`npx "@uncoil.dev/sdk" fix <runId> "what fixed it"` saves a short note (up to 500 characters) on a failed run. Uncoil groups failures by cause, so the next run that fails the same way shows the note as `known_fix` in `GET /api/v1/runs/{runId}`. It reads `UNCOIL_API_KEY` like `doctor` and accepts `--key`, `--region`, `--host` and `--json`.

`npx "@uncoil.dev/sdk" verify <runId>` tells you whether the fix worked: how many runs failed the same way since your newest fix note, against the same length of time before it (up to 30 days, and always the last 30 days when that stretch has under 20 runs), with the last run that still failed. It compares runs from one setup (environment, trace name and step, with both the tool and the model when the step has both), the one where the error failed most before the fix, and names it in the output and in the `cohort` field. `--since` takes `2h`, `7d`, a date or a release name instead; `--group <id>` checks an error group from the Tracing page (with `--since`). With few runs it says what it has seen ("3 runs since, none failed the same way"), and about how many more clean runs would show the fix worked (`runsNeeded`; at least 20 runs since are needed, and an error seen under 3 times before can never be shown fixed by clean runs alone). It says "not tested yet" when no run since reached the failing step, "happened again" when some of the few runs since failed the same way, "still failing" when they all did or when the same error ended a run in any other setup since (`failedElsewhere`; runs a retry saved are counted in `recoveredElsewhere`), "came back" when the last 24 hours fail at over half the earlier rate, "cannot compare" when the failing step names no trace and no tool or model, and "runs recover" when the error still happens but a retry saved every run that hit it since, where runs used to end on it (`recoveredBefore` and `recoveredAfter` count the saved runs). It says "error gone, but check the cause" when no run failed since but a tool that came back empty in the runs that failed still does, and names that tool and a run to read (`emptyStep`): a patch that only blocks the failing step looks like this. Exit codes: 0 fixed, error gone, better, runs recover, too early, no baseline, too few earlier failures or cannot compare, 1 still failing or came back, 2 usage mistake or error, so it can gate a CI job. `latestRunFailed` in the JSON (and a "latest run failed this way" line) says the newest run since the fix failed this way, whatever the verdict. It uses `GET /api/v1/fixes/check`.

`npx "@uncoil.dev/sdk" open [runId]` opens your dashboard in the default browser: the run in the trace viewer when you pass a run id, otherwise the project's runs list. The project comes from `UNCOIL_PROJECT_ID` (saved by `login`, read from `.env.local`/`.env`); without it the dashboard root opens. Use `--print` to print the address instead, and `--region` or `--host` to pick the host.

`npx "@uncoil.dev/sdk" doctor` also reads `.env.local`/`.env`, and tells you which project traces will land in (`Traces will land in: <name>`). It fails if `UNCOIL_PROJECT_ID` points at a different project than the key.

`npx "@uncoil.dev/sdk" mcp install` adds the Uncoil trace MCP server to this project's coding agent config so it can read your runs. Claude Code is the default (`.mcp.json`); pass `--client cursor` for `.cursor/mcp.json`, `--client vscode` for `.vscode/mcp.json` `--client opencode` for `opencode.json` or `--client codex` for `.codex/config.toml` (Codex reads the key from `UNCOIL_API_KEY`). `--client claude-desktop` edits Claude Desktop's own config in your user folder and runs the server through `mcp-remote`; because that app cannot read variables, this is the one client where the key is written into the file, so keep it private and restart the app. The entry uses your region's host (`--region`, `--host`, or the region `login` saved to `.env.local`) and refers to the key as `UNCOIL_API_KEY` by name, so the key itself is never written. Editors do not read `.env.local`, so set `UNCOIL_API_KEY` in the environment you start the editor from; the command warns when the key is only in `.env.local`. Existing servers in the file are kept, running it again changes nothing, and a file that is not valid JSON is left untouched. `--dry-run` prints the result without writing.

## Project check

```bash
npx "@uncoil.dev/sdk" init
```

Looks at the `package.json` in the current folder and prints one line: the language, the framework (Next.js, Vite or plain Node), the package manager, the model libraries it found (OpenAI, Anthropic, Vercel AI SDK, LangChain) and the file where tracing should start, e.g. `Found: TypeScript · Next.js · pnpm · OpenAI · tracing goes in src/instrumentation.ts (new file)`. It does not change any file. Add `--json` for machine-readable output.

Add `--write` to set the project up in one step, with no prompts: it appends an empty `UNCOIL_API_KEY=` line to `.env.local` (adding the file to `.gitignore` in a git repo) only when that file has no such line, and creates a small `uncoil.ts` (or `uncoil.js`) next to the startup file only when it does not exist. An existing key or file is never overwritten or printed. It then prints the next commands for your package manager: install the SDK, `npx "@uncoil.dev/sdk" login`, `npx "@uncoil.dev/sdk" doctor`. Running it again changes nothing.

### Topics

`npx "@uncoil.dev/sdk" topics` lists what your traces are about: topic names, counts, error rates and sample trace ids. It reads `UNCOIL_API_KEY` like `doctor` and accepts `--key`, `--region`, `--host` and `--json`. The same data is available read-only over HTTP: `GET /api/sdk/topics` with `Authorization: Bearer <api key>` returns `{ total, sampled, topics }` and accepts the same filter query parameters as the trace list.

`npx "@uncoil.dev/sdk" status` shows which project, API key prefix (never the full key) and host this folder uses, and whether the host accepts the key and has received traces in the last 24 hours. It accepts `--key`, `--region`, `--host` and `--json`, and exits 1 when the key is missing or rejected or the host cannot be reached. With `--json`, stdout holds only JSON; a failure prints `{"ok": false, "error": {"code": "...", "message": "..."}}` instead. Exit codes: 0 ok, 1 failure, 2 usage mistake.
`npx "@uncoil.dev/sdk" test-trace` sends one small 3-step run (a model call, a tool call and a final answer, tagged `uncoil-test-trace`) with your key and prints the link to it in your dashboard. If sending fails it prints the same diagnosis as `doctor`. It accepts `--key`, `--region`, `--host` and `--json`, exits 1 on failure, and counts as one trace on your plan.
`npx "@uncoil.dev/sdk" cost <runId>` prints what a run cost: its ten costliest steps with their share of the total, and how much repeated identical calls wasted. It accepts `--key`, `--region`, `--host` and `--json`, exits 1 when the run is not in your project, and uses `GET /api/v1/runs/{id}/cost` with `Authorization: Bearer <api key>`.

`npx "@uncoil.dev/sdk" runs` lists recent runs, newest first: date and time in UTC, status, duration, cost, run id and name, with the first error (trimmed) under a failed run. `--failed` keeps only failed runs, `--since 30m|24h|7d` sets the window (default 24h), `--limit` sets the count (1 to 20, default 20), and `--json` prints the runs as a JSON array. It also accepts `--key`, `--region` and `--host`, and uses `GET /api/v1/runs`.

`npx "@uncoil.dev/sdk" users costs` prints cost, runs and failed runs per end user, most expensive first, with a total line, so you can bill your own users. Runs without an end user are grouped as `(no user)`. `--month 2026-11` picks a calendar month, `--from 2026-11-01 --to 2026-11-15` picks a date range (UTC, both days included, at most 92 days), and with neither it uses last calendar month. `--csv` prints the CSV file (`endUserId,costUsd,runs,failedRuns`) to stdout, so `> costs.csv` saves it, and `--json` prints the JSON. It also accepts `--key`, `--region` and `--host`, and uses `GET /api/v1/users/costs`.
`npx "@uncoil.dev/sdk" tail` prints the runs from the last hour, then each new run as it arrives (polled every few seconds, oldest first): start time in UTC, status, name, duration, cost and run id, with the first error under a failed run. Press Ctrl+C to stop. It reads `UNCOIL_API_KEY` like `doctor` and accepts `--key`, `--region`, `--host` and `--json` (one JSON object per line). It uses `GET /api/v1/runs` with `Authorization: Bearer <api key>`.

`npx "@uncoil.dev/sdk" check --release v1.4.0 --max-fail-rate 0.05 --max-p95 8000` reads the runs tagged with a release (or from the last `--since` window, default 24h, at most 7d) and passes or fails them against your limits, so a CI job can stop a bad release. Limits: `--max-fail-rate` (0 to 1), `--max-p95` (milliseconds), `--max-avg-cost` and `--max-cost-per-run` (USD). A check with no runs fails unless you pass `--allow-empty`. A limit that no run has data for (for example `--max-p95` when no run reported a duration) fails with a "no data" reason unless you pass `--allow-missing`. It prints PASS or FAIL with one line per broken limit (`--json` prints the result), and exits 0 on pass, 1 on fail and 2 on bad usage or a rejected key. It reads `UNCOIL_API_KEY` and accepts `--key`, `--region` and `--host`.

`npx "@uncoil.dev/sdk" report <runId>` prints a Markdown postmortem of one run to paste into an issue or PR: the first failing step, its trimmed error, cost, duration, a link to the run, and the known fix when the host returns one. Payloads are left out; `--include-io` adds the failing step's input and output, each trimmed to 2 KB. It reads `UNCOIL_API_KEY` like `doctor` and accepts `--key`, `--region` and `--host`. It uses `GET /api/v1/runs/{runId}`.


### Try the Spend Guard on your own runs

`npx "@uncoil.dev/sdk" guard simulate --max-cost 2 --max-steps 50 --max-repeat 3` replays your most recent runs (100 by default, up to 500 with `--last`) against a cost cap, a step limit and/or a repeated-call rule and prints how many runs the guard would have stopped, the estimated spend avoided and the three costliest stops. It is read-only: it only calls `GET /api/v1/runs` with your key and changes nothing. Run summaries hold totals, so the estimate assumes spend grows evenly across a run's steps. `--max-repeat 3` stops a run on its fourth identical tool call (same tool, same arguments); it reads the spans of up to 100 runs that are long enough, 5 at a time, through `GET /api/v1/runs/{runId}/spans`. It accepts `--key`, `--region`, `--host` and `--json`.

### Import a gateway log export

`npx "@uncoil.dev/sdk" import export.json --format gateway-json` reads a request export from an LLM gateway (a JSON array, JSON lines, or a CSV with a header row) and sends each row to Uncoil as one run. Model, token counts, latency, cost, request and response bodies are kept; the user id becomes the end user, the session id becomes the session, and custom properties become run metadata. Imported runs are tagged `gateway-import`, and rows without a request id are skipped. Helicone exports work as they are: its CSV export is keyed by response id, and its `Helicone-Session-Id` property becomes the session. Add `--dry-run` to count what would be imported without sending anything or needing a key. It accepts `--key`, `--region`, `--host` and `--json`.

For a Portkey log export (the JSON lines file from Portkey's Exports page or logs export API), use `--format portkey-json`. Portkey records cost in cents, so it is divided by 100 (a cost in another currency is left out); its token, timing and status fields are read under Portkey's own names, logs that share a trace id become one run, and the `_user` metadata key becomes the end user. Imported runs are tagged `portkey-import`.

For a Langfuse observations export (from the UI download, the observations API or blob storage), use `--format langfuse-json`; for LangSmith runs saved as JSON (an array, JSON lines or a `runs` array, for example from `list_runs`), use `--format langsmith-json`. Each observation or run becomes one step under its parent, steps that share a trace id become one run, and a failed step keeps its error message. Model, tokens, USD cost, duration, user and session (LangSmith: the `thread_id` metadata) come along. Imported runs are tagged `langfuse-import` or `langsmith-import`.

For a provider usage export with one row per period or request (a timestamp, model, input and output token counts and cost), use `--format usage-csv`. Each row becomes one LLM call tagged `usage-import`, with no request or response text. Rows without a model are skipped, and importing the same file twice sends the same run ids rather than new ones. Try it first with `--dry-run`.

For an OTLP/JSON traces export (a file with `resourceSpans`), use `--format otlp-json`. Spans are posted to `/api/otel` in batches of 100, and `--dry-run` prints the span and trace counts. Protobuf exports are not supported; export as JSON.

## Setup checker

Not seeing traces? One command checks your key, region and network, sends a test trace, then looks for a run from your own agent:

```bash
npx "@uncoil.dev/sdk" doctor
```

It reads `UNCOIL_API_KEY` (and `UNCOIL_REGION` / `UNCOIL_HOST` if set), tells you in plain words what is wrong and how to fix it, and exits with code 1 if anything fails. It also exits with 1 until a run from your own agent that ended in the last hour has arrived, recorded as one run with its tools: the test trace alone only proves the key and connection. Options: `--key`, `--region eu|us`, `--host`, `--no-send` (skip the test trace) and `--json`. You can also call `runDoctor()` from code. The test trace is named "Uncoil setup check" and tagged `uncoil-doctor`; it counts as one trace on your plan. If OpenTelemetry exporter variables are set, it also warns (without failing) when `OTEL_EXPORTER_OTLP_PROTOCOL` is `http/protobuf` or `grpc`, which Uncoil does not accept, or when `OTEL_EXPORTER_OTLP_ENDPOINT` points at another host without an `Authorization=Bearer ...` entry in `OTEL_EXPORTER_OTLP_HEADERS`. When the key's project is known, the report links straight to the test trace in your dashboard (`traceUrl` in `--json` output). The text report ends with a link to the troubleshooting guide for traces that do not appear.
