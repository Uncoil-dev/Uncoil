# Uncoil Python SDK

See the exact step where your AI agent failed, and what the run cost.

Uncoil records each agent run as one trace: every model call, tool call, retry, failure and cost. It also ingests OpenTelemetry. Free plan available. Docs: [uncoil.dev/docs](https://www.uncoil.dev/docs). New to agent observability? Read the [complete guide](https://www.uncoil.dev/blog/ai-agent-observability-complete-guide).

[![A failed run in Uncoil, with the step that broke marked and its error beside it](https://raw.githubusercontent.com/Uncoil-dev/Uncoil/main/docs/images/readme-failed-run.png)](https://www.uncoil.dev/demo/project)

## Installation

```bash
pip install uncoil-sdk
```

The package name is `uncoil-sdk`, and you import it as `uncoil`. The PyPI package named `uncoil` is a different tool by another author, so `pip install uncoil` does not install this SDK.

Requires Python 3.8 or newer. CI runs the full test suite on Python 3.12 and checks that the package installs and imports on 3.8. The SDK does not install the model libraries it traces. Add the extras for the ones you use, for example `pip install 'uncoil-sdk[openai]'` (also `anthropic`, `google-genai`, `langgraph`, `llamaindex`, `smolagents`, `openai-agents`, `claude-agent`, and `login` for `uncoil login`), or install `openai` and the others yourself.

## Quickstart

1. Create an API key on the [API keys page](https://www.uncoil.dev/dashboard/api-keys) of the dashboard. New to Uncoil? [Sign up](https://www.uncoil.dev/sign-up) first.
2. Set it as an environment variable (or add `UNCOIL_API_KEY=...` to `.env.local` or `.env` in the working folder; the client reads those when the variable is unset, and real environment values always win):

```bash
export UNCOIL_API_KEY=uncoil_sk_live_...
```

On Windows PowerShell:

```powershell
$env:UNCOIL_API_KEY="uncoil_sk_live_..."
```

The SDK sends to the region your key belongs to, so you need no extra setting. Set `region` (or `UNCOIL_REGION`) only to pin a region; a key from the other region then records nothing. A wrong key, region or host never raises into your code: the client prints one warning (or calls `on_error`), and your agent runs as usual. To send to a custom endpoint, such as a proxy or self-hosted gateway, set `host` (or `UNCOIL_HOST`); it overrides the region.

3. Install the provider library you call (the SDK does not install it; this example uses OpenAI, so run `pip install openai`, or `pip install 'uncoil-sdk[openai]'` to add it with the SDK). Then call `uncoil.init()` once at startup, decorate the function that runs your agent, and mark its tools. OpenAI, Anthropic and LangChain / LangGraph calls are recorded, sync and async, with no client wrapping:

```python
import uncoil
from openai import OpenAI

uncoil.init()  # records every OpenAI, Anthropic and LangChain call
client = OpenAI()

@uncoil.observe(type="tool")
def find_order():
    return "Order 1042: shipped"

@uncoil.trace_agent(name="support-agent")
def agent(question):
    reply = client.chat.completions.create(
        model="gpt-6-luna",
        messages=[{"role": "user", "content": f"{question}\n{find_order()}"}],
    )
    return reply.choices[0].message.content

print(agent("Where is my order?"))
```

The run shows up as one trace named `support-agent`, with the tool call and the model call as its steps. Without `trace_agent`, each model call is a run of its own. To record steps yourself, see [Manual instrumentation](#manual-instrumentation).

4. Run `uncoil doctor` to [check your setup](#setup-checker).

## Manual instrumentation

Use `trace_agent`, `llm_call` and `tool_call` when you want to record a run and its steps yourself:

```python
from uncoil import trace_agent, llm_call, tool_call

@trace_agent(environment="development", release="quickstart")
async def my_agent(query: str):
    # LLM Call
    llm_call(
        input_data=query,
        output_data="Thinking...",
        model_id="claude-sonnet-5-6",
        cost_usd=0.021,
        latency_ms=3100
    )

    # Tool Use
    tool_call(
        tool_name="web_search",
        input_data={"q": query},
        output_data="Found results...",
        latency_ms=1200
    )

    return "Final Answer"
```

A call recorded outside a `@trace_agent` function is a run of its own. It counts as two steps toward your monthly limit: the call and the end of its run.

## Steps

Inside a `@trace_agent` function, every step you record is linked to the step it ran in, so the trace graph
shows which step called which and how loops repeat. Use `span` for a block and `observe` for a function:

```python
import uncoil

@uncoil.observe(type="tool")
def search_docs(query):
    return search(query)

@uncoil.trace_agent()
def answer(question):
    for turn in range(5):
        with uncoil.span("think", type="agent"):
            with uncoil.span("chat", type="llm", input=question) as step:
                reply = call_model(question)
                step.set_output(reply.text)
                step.set(model="claude-sonnet-5-6", input_tokens=reply.usage.input, output_tokens=reply.usage.output)
            if reply.done:
                return reply.text
            search_docs(reply.query)
```

`type` is one of `agent`, `llm`, `tool`, `retrieval` or `span`. Errors are recorded with their type and
message. Concurrent runs (threads or asyncio tasks) stay in separate traces; for threads inside one run, see
[Tools that run in parallel](#tools-that-run-in-parallel). Inputs and outputs have obvious
secrets (bearer tokens, API keys, JWTs, `password=` values) removed and are capped at 10,000 characters.
A longer text keeps its start and its end, with a note in between that says how much was left out. A long prompt keeps its first
message and its newest ones. Avoid sending anything else you would not want stored.

### Agents that stream

A function that streams its answer with `yield` works the same way, async or not. The run stays open until the stream
ends, with every model call and tool inside it, also when a web framework such as FastAPI reads the stream:

```python
@uncoil.trace_agent()
def answer(question):
    for chunk in stream_model(question):
        yield chunk
```

If the reader stops early, the run ends as completed with what was sent so far and `cancelled: true` in its metadata.
A timeout around the code that reads an async stream, such as `asyncio.wait_for`, looks the same, so failure alerts do not
fire for it. A timeout inside the agent's own code raises `TimeoutError` and fails the run.

A normal generator that nobody reads any more can show as running until Python cleans it up; that wait is not counted in its
duration.

An agent that returns a stream made elsewhere stays one run too: a generator, a FastAPI or Starlette `StreamingResponse`, a
Flask `Response` with a streamed body, or a Django `StreamingHttpResponse`.

```python
@app.post("/chat")
@uncoil.trace_agent()
async def chat(question: str):
    return StreamingResponse(stream_model(question), media_type="text/event-stream")
```

You get the same response object back, with the same status, headers and chunks, and each chunk is passed on as it comes. The
run's output is the type and size of the answer, or its text with `UNCOIL_CAPTURE_ALL_TEXT=true`. A tool that breaks while the
answer is sent fails the run, and a closed browser tab cancels the agent's work and ends the run as completed with
`cancelled: true`. A stream that nobody reads ends its run when Python drops it. On a host that may freeze your app after
the answer, call `uncoil.flush()` before you return the stream, as in any other handler: the end of the answer then waits
until the run's last spans are sent, for up to 2 seconds. The chunks are not delayed. If the reader leaves early nothing waits,
so there those spans are only sent if the app runs again.

Flask and Django work the same way, in sync and async views:

```python
@app.post("/chat")
@uncoil.trace_agent()
def chat():
    return Response(stream_model(request.json["question"]), mimetype="text/event-stream")
```

A Flask view may also return the generator itself, alone or with a status and headers. Files from `send_file` and
`FileResponse` are left alone, and their run ends at once.

After `uncoil.flush()`, the end of the answer can wait for up to 2 seconds here too. When a normal (not async) view returns a
response object, the wait comes while the server closes the response. Over HTTP/1.1 the visitor then usually has the whole
answer already. Over HTTP/1.0, which some proxies use, the connection closes after the wait.

### Tools that run in parallel

Python does not tell the threads of a `ThreadPoolExecutor` which run is current, so their steps end up in runs of their
own, without the session or user. Wrap the function you hand to the pool with `in_current_run`:

```python
from concurrent.futures import ThreadPoolExecutor

@uncoil.trace_agent()
def answer(question):
    with ThreadPoolExecutor() as pool:
        return list(pool.map(uncoil.in_current_run(search_docs), plan_queries(question)))
```

It works the same with `pool.submit(uncoil.in_current_run(search_docs), query)`, `threading.Thread` and
`loop.run_in_executor`. Call it inside the agent, where you hand over the work. The steps hang from the step that is open
there, and `max_steps` and the Spend Guard count them. Runs can share one pool without mixing. Wait for the results before
the agent returns, because the run ends at that point. If a limit stops work that is still going after that, the
finished run changes to failed. `asyncio.gather` and `asyncio.to_thread` need nothing. A
`ProcessPoolExecutor` is not covered.

A generator function, or a lambda that returns a coroutine, is not covered either: its code runs after the call has
returned. Wrap a function that reads the generator to the end instead.

### Mark a returned failure as failed

A run counts as failed when an exception leaves the traced function. If your agent catches its errors and returns them, say
what a failed result looks like with `failed_when`:

```python
@uncoil.trace_agent(failed_when=lambda result: result["status"] == "failed" and (result.get("error") or True))
def refund_order(order_id):
    ...
```

Return `True`, a reason or an exception for a failure, and anything falsy for a good result. An empty reason counts as good,
which is why the example ends with `or True`. Your caller gets the same result as before, and the run shows both the result
and the reason, with the error type `AgentFailed` when you gave no exception. Streamed answers are not checked: raise in the
stream instead.

### Stop runaway loops

Pass `max_steps` to `trace_agent` to cap how many steps one run may start (nested steps count). When the next
step would go over, the SDK records a `loop_aborted` step with the reason, then raises `uncoil.StepLimitError`,
which fails the run so the trace shows why it stopped. It is off unless you set it.

```python
@uncoil.trace_agent(max_steps=50)
def agent():
    while True:
        with uncoil.span("think"):
            call_model()

try:
    agent()
except uncoil.StepLimitError:
    pass
```

### Spend Guard: cost cap, loop stop, kill switch

Pass `guard` to `trace_agent` (or `span(..., root=True, guard=...)`) and every step, wrapped model call and
wrapped tool call in the run is checked in your code *before* it runs. The model never decides whether to stop. Model and tool steps reported by the OpenAI Agents, LangGraph, smolagents, LlamaIndex and Claude Agent integrations count too. LangGraph, smolagents and Claude Agent runs are stopped on their own (for Claude, pass `hooks=tracer.hooks()` as shown below). OpenAI Agents runs need the hook below. LlamaIndex runs cannot be stopped from its tracing: check `uncoil.current_guard().stopped` between your own calls. A run that finished anyway keeps its answer, unless another agent in the same run was stopped.

Dollar caps on Claude agents need `calculate_cost` on the tracer. Claude reports the full output token count of a turn
only with `include_partial_messages=True`; its own `max_budget_usd` option is a good second cap.
A Claude turn counts once your code reads it from `watch()`, so a slow reader can miss a cost or token cap. After a
failed tool Claude starts one more model turn, and the run ends at the next tool call.

The OpenAI Agents SDK ignores errors from tracing processors, so raise the stop from its run hooks. Without them a
limit is recorded and a warning printed, but the run goes on and returns its answer. The hook runs just before the guard
checks a model call, so the call that reaches a limit still goes out, with its tools, and the run stops before the next one:

```python
from agents import RunHooks, Runner

class StopWithGuard(RunHooks):
    async def on_llm_start(self, *args):
        guard = uncoil.current_guard()
        if guard and guard.stopped:
            raise uncoil.GuardStopError(guard.stopped)

# inside the guarded run
result = await Runner.run(agent, question, hooks=StopWithGuard())
```

With `trace_include_sensitive_data=False` that SDK leaves out inputs, so the loop stop cannot see repeated calls; the
other limits still work. Its runs also end at 10 turns by default, usually before the loop stop acts: set
`loop={"max_tool_repeats": 3}` or raise `max_turns`.

If you just want sensible limits, pass `guard="safe"`: it stops a run at $5 of spend, 100 steps or 3 identical repeats in a row, with no remote kill switch. Pass a policy object to set your own values.

To try limits on production traffic first, set `dry_run=True` on the policy. The guard never raises: the first time a limit would have stopped a run, it adds one `guard_stop` step with `dry_run: true`, calls `on_stop` and prints one line to stderr, and the run carries on.

- **Cost cap:** `max_cost_usd`, `max_tokens`, `max_steps` and `max_duration_ms`. Before each step the guard
  reserves the cost of the most expensive model call so far (or your `estimate_cost_usd`) and counts calls still in flight.
  A call that costs more than any before it can still take the run past the cap, and so can the first calls of a
  run when they start together, because there is nothing to reserve from yet. Set `estimate_cost_usd` to close that gap. Dollar costs come from `calculate_cost` on the wrappers or `step.set(cost_usd=...)`.
- **Per-user and per-session caps:** `max_cost_per_user_usd` (rolling `user_window_ms`, 24 hours by default) and
  `max_cost_per_session_usd` stop new steps once the client's `end_user_id` or `session_id` has spent that much across
  runs in this process (reason `user_cap` or `session_cap`). Runs without that id are not limited.
- **Loop stop:** trips when the same action keeps giving the same result (three times by default), when the
  run cycles through the same two to four steps, or when it keeps hitting the same error. Ids, timestamps and
  long numbers are ignored when comparing, so near-identical calls count as repeats. A tool call
  that repeats with model calls in between gets one printed warning after 10 repeats and the run goes on, because an agent
  can be waiting for a job. To stop such runs, set `loop={"max_tool_repeats": 20}`. That count compares the complete input and result, so different records never match.
- **Kill switch:** `kill_run(run_id)`, `kill_agent(name)` or `kill_all()` stop runs at once; a killed agent
  refuses new runs until you call `resume_agent(name)` or `resume_all()`. A step already running cannot be
  interrupted, so watch `current_guard().stopped_event` in long calls; the run ends as stopped when the step returns.
- **Remote kill switch:** add `remote_kill_switch=True` to obey the kill switch on your Uncoil project. Flip it
  for one run, one agent or the whole project with `POST /api/guard/halts` (body `{"scope": "agent",
  "target": "planner", "reason": "..."}`, your API key as the bearer token) and clear it with `DELETE` on the
  same address. Guarded runs check before they start and every 2 seconds (`refresh_ms`). If the switch cannot
  be reached for 10 seconds (`max_stale_ms`), or at the start of a run, the run stops. Trouble sending traces
  never stops a run. The check at the start of a run is a blocking request, also in async code.
- **Project cost cap (Pro and Team):** set a cost cap per run for the whole project with `npx "@uncoil.dev/sdk" guard set-cap 5`
  (or `PUT /api/guard/cap`). Runs with `remote_kill_switch` on fetch it with each check and apply the lower of it and their
  own `max_cost_usd`. If the cap cannot be fetched, the last cap seen (or your own) stays in force.

If a check itself fails, the run stops (fail closed). A stopped run raises `GuardStopError`. The error carries `reason`, `primitive`, `limit`, `observed`, `scope` and `failed_closed`,
and its message names the limit, the value reached, what was spent and links to the docs. Its `receipt`
says which limit tripped, the limit against the value seen, the last steps, what was spent, and the last state
you saved with `current_guard().checkpoint(state)`. The same receipt is added to the trace as a `guard_stop` step.

```python
import uncoil
from uncoil import GuardPolicy, GuardStopError

@uncoil.trace_agent(name="planner", guard=GuardPolicy(
    max_cost_usd=2, max_duration_ms=10 * 60_000, loop={"max_repeats": 3}, remote_kill_switch=True))
def run_planner(task): ...

try:
    run_planner(task)
except GuardStopError as stop:
    print(stop.receipt["primitive"], stop.receipt["message"])
# From anywhere in the same process: uncoil.kill_agent("planner")
```

### Server-side cost caps across servers

`client.orchestrate(policy=RuntimePolicy(enforcement_mode="enforce", ...), ...)` asks your Uncoil project
before each model call, so caps hold across every server that uses the same key. `max_cost_per_run` and
`max_cost_per_day` cap a run and the whole project for the UTC day. `max_cost_per_user_per_day` caps each end
user for the UTC day; it applies when the call has an end user (`end_user_id=` on `orchestrate`, on
`trace_agent` or on the client). A stopped call raises `CostCeilingExceeded` and is recorded with reason
`cost_ceiling`, `daily_cost_ceiling` or `user_cap`. If the project has its own cap too, the lower one applies.

Caps count what `calculate_cost` returns, so pass it: a call without it counts as $0, and so does a call that
fails or times out. Once spend reaches a cap, the next call is refused. A call already running can go past it, and
calls started at the same moment can all pass the check, so set the cap below the most you can afford to lose. If
Uncoil cannot be reached, calls go ahead until this client alone has spent the cap in your policy. A server that hangs
adds up to 5 seconds before each call and 5 after it.

Two warnings tell you when the shared count is off, each once per client: `cost_check_failed` when a check got no
answer, and `cost_record_failed` when the cost of a finished call may not have been counted. In our load test every cost was
counted with 100 calls finishing at the same moment in one project; with 200, about 4 in 10 were lost.

Only calls made through `orchestrate` use these caps. Calls through `wrap_openai`, `wrap_anthropic` and `init()` do not;
the Spend Guard checks those. A cap set only on the project is checked only when the policy in your code also lists a
cap that applies to the call, so put the caps in the policy.

## Features

- **@trace_agent Decorator:** Automatically captures run lifecycle and errors.
- **Granular Spans:** Manually record LLMs, tools, and custom decisions.
- **Cost Tracking:** Monitor your infrastructure spend in real-time.
- **Asynchronous & Synchronous Support:** Works with `async/await` or standard functions.
- **Session context:** Attach `session_id`, `end_user_id`, `environment`, `release`, and `tags` to connect related traces. A span accepts up to 20 tags of up to 64 characters each; the SDK keeps the first 20, cuts longer tags to 64 characters and warns once (`bad_tags`), so spans are still sent. Pass `metadata` to the client (for example `metadata={"service": "checkout", "customer_tier": "pro"}`) to add the same keys to every span; metadata on a span wins for the same key. A metadata value (string, dict or list) longer than 10,000 characters is cut the same way, so one large value cannot get the span rejected.
- **Environment default:** When `environment` is not set, spans use `UNCOIL_ENVIRONMENT`.
- **Automatic release:** When `release` is not set, the client uses `UNCOIL_RELEASE`, then the commit variable of the deploy platform (Vercel, Railway, Render, Netlify, Cloudflare Pages, GitHub Actions, GitLab CI), then the short commit of the local git checkout. The local lookup runs once, times out quickly and is skipped when git is missing.

### Parity with the TypeScript SDK

| Feature | Python | TypeScript |
| --- | --- | --- |
| Init options (`api_key`, `host`, `region`, `release`, `environment`, `tags`, `sample_rate`, `redact`, `on_error`, `capture_content`, `enabled`) | yes | yes |
| Default `metadata` on every span | `metadata=` | `metadata` |
| Spend Guard and kill switch | yes | yes |
| Project cost cap read from the remote check | yes | yes |
| Flush on exit, with an opt-out | `flush_on_exit=False` | `flushOnExit: false` |
| Automatic release tag | yes | yes |
| `uncoil rerun <run_id> <file>:<function>` | yes | yes |
| `uncoil rerun --set <name> <file>:<function>` | yes | yes |
| `uncoil fix <run_id> "note"` | yes | yes |
| `uncoil check` release gate | yes | yes |
| `uncoil guard simulate` (replay recent runs against a cap) | yes | yes |
| Per-span debug printing (`UNCOIL_DEBUG`) | `debug=True` | `debug` |
| `test-trace` command | `uncoil test-trace` | `npx "@uncoil.dev/sdk" test-trace` |
| `import` command | `gateway-json`, `portkey-json`, `langfuse-json`, `langsmith-json`, `usage-csv`, `otlp-json` | `gateway-json`, `portkey-json`, `langfuse-json`, `langsmith-json`, `usage-csv`, `otlp-json` |

## Feedback and evaluation scores

Feedback and typed scores need the project id. The client reads `UNCOIL_PROJECT_ID` (which `npx "@uncoil.dev/sdk" login` writes to `.env.local`), or you can pass `project_id` when constructing the client:

```python
import uncoil

client = uncoil.UncoilClient(project_id="your-project-id")
run_agent("Where is my order?")   # a function decorated with @uncoil.trace_agent
run_id = uncoil.last_run_id()     # the run that call just recorded
client.feedback(run_id, True, kind="thumb", comment="Helpful answer")
client.score(run_id, "answer_quality", 0.92, data_type="numeric")
```

For a pass/fail check, call `client.score(run_id, "policy_match", actual == expected)`. The SDK infers boolean, numeric and text scores. Set `data_type` explicitly for categories. Use `feedback` for customer ratings.

If the API rejects a request, `on_error` receives `score_failed` or `feedback_failed` with the HTTP status once per error type. The agent keeps running.

## Evals in CI

`uncoil.Eval` runs your agent over a list of test cases, scores each answer from 0 to 1, records each case as a run in Uncoil, and exits with code 1 when too few cases pass or a case that passed before now fails.

```python
# evals/support_eval.py
import uncoil

uncoil.Eval(
    "support answers",
    data=[
        {"name": "refund window", "input": "How long do I have to ask for a refund?", "expected": "30 days"},
        {"name": "reset password", "input": "How do I reset my password?", "expected": "Settings"},
    ],
    task=answer_question,
    scores=[uncoil.includes, lambda input, output, expected: len(str(output)) < 600],
    min_pass_rate=0.9,  # fail under 90% (default: every case must pass)
    baseline="eval-main.json",  # a case that passed on main and fails now fails the build
    out="eval-results.json",
)
```

A scorer is called with `input`, `output` and `expected` keyword arguments and returns a number or a bool. A case passes when every score is at least `threshold` (default 1). A task that raises counts as a failed case with its error message; async tasks are awaited. `exact_match` and `includes` are built in. Pass `trace=False` to skip recording runs, or `exit_on_fail=False` to get the report back instead of exiting.

In GitHub Actions, run the eval as a step; the step fails when the eval fails:

```yaml
- run: python evals/support_eval.py
  env:
    UNCOIL_API_KEY: ${{ secrets.UNCOIL_API_KEY }}
```

## Overhead

Recording a step adds about 0.08 ms on a laptop-class machine (10,000 steps, instant transport), and a dead network never blocks your code: sends happen on a background thread and are dropped when too many are waiting. A test keeps this under 0.5 ms per step.

## Prompt deployment

Resolve a deployed prompt without shipping a new application build:

```python
client = uncoil.UncoilClient()  # reads UNCOIL_API_KEY
deployed = client.get_prompt("support-agent", "production")
client.ingest(spanType="llm_call", input=question, output=answer, promptVersionId=deployed["version"]["id"])
```

Prompt responses are cached for 60 seconds by default. Use `cache_ttl_seconds=0` or provide a `fallback` for development and guaranteed-availability behavior. When a prompt cannot be resolved and there is no cached copy or fallback, `get_prompt` raises `UncoilError` with `code` (`prompt_not_found` for a 404, `prompt_failed` otherwise), `status` and a `hint`.

## Running the tests

Install the SDK with its `test` extra before running pytest, from `packages/python-sdk`:

```bash
python -m venv .venv && . .venv/bin/activate
pip install -e ".[test]"
python -m pytest tests -q
```

This is what CI runs. Running pytest against a Python that does not have the SDK installed fails with `ModuleNotFoundError` (for example `No module named 'httpx'`), because the tests import the SDK's own dependencies.

## License

MIT

## Provider integrations

Install the optional provider/framework extras you use: `pip install 'uncoil-sdk[openai,anthropic,langgraph]'`.
Set `UNCOIL_API_KEY`; the region is taken from the key unless you set `region` or `UNCOIL_REGION`.

```python
import uncoil
from openai import OpenAI, AsyncOpenAI
from anthropic import Anthropic

openai = uncoil.wrap_openai(OpenAI())
anthropic = uncoil.wrap_anthropic(Anthropic())
async_openai = uncoil.wrap_openai(AsyncOpenAI())
# An OpenAI client pointed at Groq, Mistral, Together or OpenRouter is recorded under that provider.
# Existing create calls keep their provider response types and exceptions.
reply = openai.responses.create(model=MODEL, input="Hello")
with anthropic.messages.stream(model=MODEL, max_tokens=100,
        messages=[{"role": "user", "content": "Hello"}]) as stream:
    for text in stream.text_stream:
        print(text, end="")

# Add a callback to a compiled LangGraph invocation.
graph.invoke(inputs, config={"callbacks": [uncoil.langgraph_callback()]})

# Trace LlamaIndex queries, retrievals, LLM calls and tools (pip install 'uncoil-sdk[llamaindex]').
uncoil.llamaindex_instrument()
# Trace a smolagents agent through its step callbacks (pip install 'uncoil-sdk[smolagents]').
agent = ToolCallingAgent(tools=tools, model=model, step_callbacks=uncoil.smolagents_callback().step_callbacks)
# Trace OpenAI Agents SDK runs: each trace becomes one run with agent, tool, handoff and model steps, or a step of the
# run around it when it is inside a function with @uncoil.trace_agent.
from agents import add_trace_processor
add_trace_processor(uncoil.openai_agents_processor())
```

Claude Agent SDK (`pip install 'uncoil-sdk[claude-agent]'`): pass the tracer's hooks in the options and wrap the message stream.

```python
tracer = uncoil.claude_agent_tracer(name="my-agent")
options = ClaudeAgentOptions(hooks=tracer.hooks())
async for message in tracer.watch(query(prompt="Hello", options=options), prompt="Hello"):
    ...
```

Tool hooks record each tool call; each assistant turn is a model call with its token usage; the final result carries the run's cost and turn count. A stopped stream marks open steps cancelled.

Wrap sync or async clients once. Supported: OpenAI chat completions and Responses `create`, `parse` and `stream`,
including streams that are stopped early; OpenAI `embeddings.create` as a retrieval step (token usage and the number of vectors, not the vectors); Anthropic messages `create`/`stream` and beta equivalents, including sync/async
context managers, text streams and final messages. Close streams when stopping early. Raw-response
calls (`with_raw_response.create` for OpenAI chat, Responses and embeddings, and for Anthropic messages) are
traced too, and you still get the raw response back. With `uncoil.init()`, `with_streaming_response.create` is traced as well,
and streams behind either are recorded as you read what `.parse()` returns. Other convenience methods are passed through without instrumentation. A model call that stopped at its token limit (OpenAI `finish_reason="length"`, Anthropic `stop_reason="max_tokens"`) gets the tag `truncated`.

For chat streams Uncoil asks the provider for token counts (`stream_options`). If the provider refuses that option, the call is
sent once more exactly as you wrote it and recorded without tokens. You get the same chunks as without Uncoil: the extra last
chunk with the counts only reaches you when you ask for it with `stream_options={"include_usage": True}`. Nothing is added to
calls through `with_raw_response` or `with_streaming_response`, so a stream there has token counts when you ask for them.

Calls inside `trace_agent`/`span` inherit their run/parent and custom client. Standalone calls receive
an independent completed root. LangGraph callbacks preserve graph/node/tool/retriever/model parent IDs and
concurrent runs, and record retriever calls as retrieval steps with the query and returned documents. A LangGraph `interrupt()` ends the run as paused (`metadata.interrupted`), not failed. `llamaindex_instrument()` registers span and event handlers on LlamaIndex's instrumentation dispatcher once per process: each query, retrieval, LLM call and tool call becomes a step linked to its parent, with the model name and token usage when the provider returns them. A streamed answer, which LlamaIndex agents use, is one step that ends with the stream. For OpenAI the SDK asks for the token counts of streams (`stream_options`). OpenAI then sends one more piece at the end, with an empty `raw.choices`, so check that list before you read `raw.choices[0]`. `llamaindex_instrument(stream_usage=False)` turns this off, and streamed steps then have no tokens or cost. For other servers behind `OpenAI` or `OpenAILike`, pass `additional_kwargs={"stream_options": {"include_usage": True}}` to the LLM if the server supports it. The smolagents callback records one run per agent run, a model step for each action or planning step, and a tool step for each tool call; reaching the step limit ends the run as failed. Pass `step_callbacks` as the dict the callback provides, so planning steps and the final answer are seen too. The OpenAI Agents processor (`pip install 'uncoil-sdk[openai-agents]'`) names each run after its workflow or, without a workflow name, its first agent, and records agent, function-tool, handoff and model-call spans with token usage; model errors on a span are recorded as that step's error. A run that raises, or that hits a turn limit no error handler answers, is a failed run; one that recovers from a failure is not, and a streamed run you cancel ends as completed with `cancelled: true`. With `trace_include_sensitive_data=False` error texts that can hold private data are left out. Avoid using both framework model callbacks and a provider wrapper (or `uncoil.init()`) for the same call.
Provider packages remain optional; newer framework extras may require a newer Python than the core SDK.

Options: `client=custom_client`, `name="my-agent"`, `capture_input=False`, `capture_output=False`.
Existing redaction/size caps apply. Records include model, tokens, latency, TTFT, failures and raw usage
metadata. The SDK sends no cost by default (`costKnown=False`); Uncoil then prices well-known models from
public list prices or your project's saved prices when the span arrives. Supply
`calculate_cost=lambda usage: ...` with your own current provider rate card for your exact cost. The callback receives
`provider`, `model`, `input_tokens`, `output_tokens`, and raw `usage` (including cache details).
Missing usage is not estimated. Telemetry failures do not change provider results or exceptions.

Anthropic total input tokens include uncached input plus cache reads and cache writes, also through
LangChain, LlamaIndex or the Claude Agent SDK; the original
usage breakdown remains in metadata for rate-card calculations. See the [provider’s token breakdown](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).

## Framework one-liners

Quickest start: call `uncoil.init()` once at startup. Every OpenAI, Anthropic and LangChain / LangGraph call is traced, sync and async, with no client wrapping (`UNCOIL_API_KEY` is read from the environment). Libraries that are not installed are skipped, and `uncoil.uninit()` switches it off.

```python
import uncoil
uncoil.init()
```

Calls made through a client you also wrapped with `wrap_openai` are recorded once, and model calls inside LangChain are recorded by the LangChain handler only. The OpenAI Agents processor also records each model call once with `init()` on. Do not use `init()` next to `llamaindex_instrument()` or `smolagents_callback()`: OpenAI and Anthropic calls would then be recorded, and counted, twice. The Vercel AI SDK is JavaScript-only.

```python
import uncoil

tools = uncoil.trace_tools({"search_docs": search_docs, "send_email": send_email})  # plain or async functions; MCP error results are recorded as failures
client = uncoil.wrap_openai(OpenAI())   # also wrap_anthropic, langgraph_callback
```

For the Google Gen AI SDK (`google-genai`), wrap the client once. `client.models.generate_content` and `generate_content_stream` (and the same calls on `client.aio.models`) are traced with model, input, output, latency, tokens (reasoning tokens count as output), tool calls and errors; everything else on the client is untouched. Calls through `client.chats` are not recorded, and the SDK warns when you use it. When the library runs your tools itself, the step has the tokens of the last request only:

```python
import uncoil
from google import genai

client = uncoil.wrap_google_genai(genai.Client())   # reads GEMINI_API_KEY
reply = client.models.generate_content(model="gemini-3.8-flash", contents="Hello")
```

Copy-paste starters live in [`templates/`](https://github.com/Uncoil-dev/Uncoil/tree/main/packages/python-sdk/templates).

## Sampling, redaction and clearer errors

```python
import re
import uncoil

client = uncoil.UncoilClient(
    sample_rate=0.1,                                   # record about 1 in 10 runs; each run is kept or dropped whole
    redact={"patterns": [re.compile(r"ACME-\d{6}")]},  # emails, phones and card numbers are masked by default; add your own
    on_error=lambda error: log(str(error)),            # problems come with a plain-language fix (error.hint)
)
```

If no API key is set, the client prints one warning and records nothing; decorated functions still run and return as usual.

With patterns or a function of your own, a text over 10,000 characters keeps only its start, not its newest messages. A value across a cut could otherwise escape your rule, and a slow pattern could hold up your app.

Spans that report an error are kept even when their run was not sampled (`keep_errors=False` turns that off). Common secrets such as bearer tokens, API keys of the big providers and `password=` values are removed, and emails, phone numbers and card numbers are masked before steps, feedback and scores leave your app. To send them as they are, pass `redact={"pii": False}`. Metadata you attach yourself and files you send with `import` are not masked.

## Runtime policy, helpers and errors

Names the package exports beyond the client and decorators:

- `uncoil.RuntimePolicy` sets limits for a call: `max_cost_per_run`, `max_cost_per_day`, `fallback_chain`, `max_attempts`, `backoff_ms` and `latency_budget_ms`. It only blocks calls when `enforcement_mode="enforce"`; the default `"observe"` just records.
- `uncoil.CostCeilingExceeded` is raised when a cost limit stops a call (`ceiling`, `current_cost` in USD, and `daily`). `uncoil.LatencyBudgetExceeded` is raised when a call goes over its latency budget.
- `uncoil.CancellationToken` is handed to your call function so it can stop early: check `token.is_cancelled` or call `token.check()` in long loops.
- `uncoil.current_run_id()` and `uncoil.current_span_id()` return the ids of the run and step you are inside, for logs and feedback.
- `uncoil.build_redactor(pii=True, patterns=None, fn=None)` builds the same clean-up the client applies to prompts and answers.
- `uncoil.sample_bucket(run_id)` returns a stable number from 0 to 1 for a run id; a run is kept when it is below `sample_rate`.
- `uncoil.load_uncoil_env()` copies `UNCOIL_*` lines from `.env.local` and `.env` into the environment. Values already set win.

## Turn tracing off

Set `UNCOIL_DISABLED=1` (also `true`, `yes` or `on`, any case) in staging, unit tests or CI to make the client a no-op. Your code still runs, but nothing is sent to Uncoil and no warnings are printed, even without an API key. Any other value, or no value, leaves tracing on.

```python
client = uncoil.UncoilClient(enabled=False)
```

An explicit option wins over the environment variable, so `enabled=True` turns tracing on even when `UNCOIL_DISABLED` is set. The variable is read when the client is created.

## Keep message content out

Set `UNCOIL_CAPTURE_CONTENT=false` (also `0`, `no` or `off`, any case) to record runs without any message text. Names, timings, token counts, cost, status, the error type and a safe error code (`metadata.errorCode`: an HTTP status such as `429`, or a short code such as `ECONNRESET`, never message text) are still sent; prompts, answers, tool inputs and outputs, error messages and feedback or score comments, stack traces and text score values are not. Metadata you attach yourself is still sent. Any other value, or no value, captures as before. The line can also be in `.env.local` or `.env`, wherever the key is set.

The `import` command follows the switch too: rows are sent without their text, and an OTLP file is refused, because it is sent as it is.

Some text is not sent unless you turn it on with `UNCOIL_CAPTURE_ALL_TEXT=true` (or `capture_all_text=True`):

- the arguments of a function wrapped with `trace_agent`.
- the text of an agent that is a normal generator, and of a stream that a wrapped function returns, such as a `StreamingResponse`. The trace shows `[stream, 12 parts]` or the type and size instead, and only the type of an error that breaks the stream. Async generator agents and `observe` generators are recorded as before.
- the prompts, tool inputs, error causes, session and user ids that the OpenAI Agents SDK adds after a step has started.
- the prompts and answers of model calls that SDK 0.8.1 and older did not record, such as calls inside a LangGraph node and the Anthropic tool runner.
- the arguments of the tool calls in a LangChain or LlamaIndex reply, in a smolagents step that failed, and of a Claude agent that runs without hooks. The names of the tools are shown.

Model, tokens, cost, time and status are always recorded. Prompts and answers of other model calls, tool inputs and results, and what an agent returns are sent as before. `capture_content=False` wins over this setting.

Images in prompts are not sent unless you turn it on: the trace shows a short note where the image was. The SDK recognizes PNG, JPEG, GIF, WebP, AVIF, HEIC, TIFF and BMP data, `data:image` addresses and parts marked as an image. It cannot recognize an image that your own code cut into separate streamed pieces or encoded in another way, and `uncoil import` sends the file you give it as it is. Set `UNCOIL_CAPTURE_IMAGES=true` (or `capture_images=True`) to see them in the trace viewer. Inline images (OpenAI `image_url`, Anthropic `image` and Gemini `inlineData` parts) are then sent as attachments, up to 4 per step and 150 KB each; larger ones are left out and only their size is recorded. The SDK's text redaction cannot clean pixels. With content capture off no images are sent.

```python
client = uncoil.UncoilClient(capture_content=False)  # overrides the environment variable
```

The variable is read when the client is created. `uncoil.init(capture_content=False)` does the same for everything the SDK sends in this process, also for clients that say otherwise and for `trace_agent`. It stays off until `uncoil.init(capture_content=True)`. Spans sent this way carry `contentRecorded: false` in their metadata. The run page labels their input and output "Content not recorded".

## Sending spans in the background

Spans are queued and sent from up to 8 background threads, so tracing never waits on the network. When a run goes over your plan's spans per minute, the rest wait and are sent when the minute is over; `on_error` gets one `rate_limited` error. A program that ends during that pause does not wait for it. When the program exits, queued spans are sent for up to 5 seconds, or until Uncoil accepts nothing for two seconds. If some are still waiting then, the SDK prints how many. Pass `flush_on_exit=False` to the client to skip that and manage it with `flush()` yourself. In short scripts, serverless handlers or workers that are frozen between requests, call `flush()` before returning:

```python
uncoil.flush()  # waits up to 10 seconds by default for every client; client.flush() waits for one. Returns False if spans were still waiting, at once when the pause for the per-minute limit is longer than the timeout.
```

The SDK does not write your spans to disk. When Uncoil cannot be reached, unsent spans wait in memory (up to 5,000, or about 32 million characters of text) and are tried again for up to 10 minutes, with pauses that grow to 30 seconds. Your agent does not wait for this, a script that ends waits a few seconds at most for the next try, and `flush()` with its default timeout does not wait for the next try. A longer timeout does, for up to a minute without an answer. Spans that Uncoil has not received when the process ends or is killed, or after those 10 minutes, are lost. To keep them, set `UNCOIL_SPOOL=on` or pass `spool=True`: each span is then first written to a file under `~/.uncoil/spool`, and the next start of your app sends what was left. That file holds prompts and answers as plain text, readable only by the user your app runs as. It is deleted once Uncoil has every span. Files older than 7 days are deleted the next time an app with this setting on starts, and each file stops growing at 10 MB. `UNCOIL_SPOOL_DIR` picks another folder, and `spool="/path"` turns it on in that folder. To stop, remove the setting and delete the folder. Where the disk is read-only, such as most serverless hosts, the SDK simply skips it.

Up to 5,000 spans can wait at once, and once more than 1,000 wait, or while Uncoil cannot be reached, about 32 million characters of text; past that, new spans are dropped and reported through `on_error` (code `queue_full`): once when it starts, and once with their number when the queue is empty again. The spans that end a run have 1,000 places of their own on top of that.

A custom `host` that uses plain `http://` (other than `localhost`, `127.0.0.1` or `::1`) reports an `insecure_host` error once through `on_error`, because the API key would travel unencrypted. The client keeps working.

When a project reaches its monthly or daily plan limit, `on_error` gets a `plan_limit_reached` or `daily_limit_reached` error that says when data is saved again and links to the plans page. A lower `sample_rate` does not lift a plan limit.

When a run wrapped in `trace_agent` fails, the SDK prints one line to stderr with the step that failed and a link to the run, for example `Uncoil: run failed at step "search_docs" -> https://eu.cloud.uncoil.dev/dashboard/<project>/tracing/<run>`. The link needs the project id (`project_id=` or `UNCOIL_PROJECT_ID`); without it the line shows the run id instead. In an interactive terminal (stderr is a TTY) a passing run prints `Uncoil: run done -> <same link>` too, only when the project id is known; set `UNCOIL_RUN_LINKS=0` to silence that line only. Both lines are off when `environment` or `UNCOIL_ENVIRONMENT` is `"production"`; pass `failure_links=False` (or `True`) to choose yourself.

Set `UNCOIL_DEBUG=1` (or pass `debug=True`) to print one `Uncoil debug:` line to stderr for each span that is sent, dropped by sampling or a full queue, and each HTTP status the ingest endpoint returns. Span content and the API key are never printed. `debug=False` overrides the variable.

## Command list

Run `uncoil` with `--help` (or `-h`) to list every command with one line on what it does. A mistyped command prints `Unknown command "..."` and exits with code 2 instead of running the setup checker; `uncoil` on its own still runs it.

## Project setup helper

`uncoil init` (or `python -m uncoil init [folder]`) reads `pyproject.toml` and `requirements*.txt`, notices OpenAI, Anthropic, LangChain, LangGraph and FastAPI/Flask/Django, and prints the install command for your package manager, the one line to add at startup (`uncoil.init()`) and the next commands. Add `--json` for one JSON object on stdout (`{"ok": true, "packageManager", "providers", "frameworks", ...}`, or the shared error object). It is read-only and changes no files, never prints a key, and warns when no `.gitignore` (in the project or a parent folder up to the git root) covers `.env` files before you save the key in one.

## Sign in from the terminal

```bash
pip install "uncoil-sdk[login]"
uncoil login
```

Opens your browser, asks you to confirm (and pick or create a project), then saves `UNCOIL_API_KEY` and `UNCOIL_PROJECT_ID` to `.env.local` (mode 0600) and adds the file to `.gitignore` in a git repo. The key comes back encrypted for a throwaway key made on your machine and is never printed. Options: `--no-browser` (print the address and code only, for SSH and CI shells), `--env-file <path>`, `--region eu|us`, `--host`, `--new-project <name>` and `--json`. With `--json`, progress lines go to stderr and stdout holds only the final result: `{"ok": true, "message", "projectId", "projectName", "envFile"}`, or the shared error object on failure. Then run `uncoil doctor`.

## Setup checker

Not seeing traces? One command checks your key, region and network, then sends a test trace:

```bash
uncoil doctor            # same as: python -m uncoil doctor
```

It reads `UNCOIL_API_KEY` (and `UNCOIL_REGION` / `UNCOIL_HOST` if set), tells you in plain words what is wrong and how to fix it, and exits with code 1 if anything fails. It also exits with 1 until a run from your own agent that ended in the last hour has arrived, recorded as one run with its tools (a server from before this check can only say that the run arrived, and `doctor` tells you so): the test trace alone only proves the key and connection. Only runs made from the folder you run it in count, so an agent in another folder cannot pass the check for you; two agents in one folder can, unless you name yours with `--agent`. The SDK keeps the ids of its recent runs in `~/.uncoil/runs` for this (ids only, never prompts or answers, and nothing when `spool=False` or `UNCOIL_SPOOL=off` is set). `doctor` sends them to Uncoil when you run it. If your agent runs in a container, on a server, in another folder or with those notes off, pass the name of its run with `--agent "support-agent"`. If the key is missing from the environment, the check reads it from `.env.local` or `.env` in the current folder, the same as the client. It never prints the key. Options: `--key`, `--region eu|us`, `--host`, `--agent`, `--no-send` (skip the test trace) and `--json`. The test trace is named "Uncoil setup check" and tagged `uncoil-doctor`; it counts as one trace on your plan. It also tells you which project traces will land in (`Traces will land in: <name>`). The text report ends with a link to the troubleshooting guide for traces that do not appear.

`uncoil status` is the quick look: it shows which project, API key prefix (never the full key) and host this folder uses, and whether the host accepts the key and has received traces in the last 24 hours. It accepts `--key`, `--region`, `--host` and `--json`, and exits 1 when the key is missing or rejected or the host cannot be reached. It sends no trace. With `--json`, stdout holds only JSON; a failure prints `{"ok": false, "error": {"code": "...", "message": "..."}}` instead. Exit codes: 0 ok, 1 failure, 2 usage mistake.

`uncoil topics` lists what your traces are about: topic names, counts and sample trace ids. It reads `UNCOIL_API_KEY` like `doctor` and accepts `--key`, `--region`, `--host` and `--json`.

`uncoil test-trace` sends one small 3-step run (a model call, a tool call and a final answer, tagged `uncoil-test-trace`) with your key and prints the link to it in your dashboard. If sending fails it prints the same diagnosis as `doctor`. It accepts `--key`, `--region`, `--host` and `--json`, exits 1 on failure, and counts as one trace on your plan.

`uncoil import export.json` brings older requests in from a gateway log export (a JSON array, an object with a `data` or `rows` array, JSON lines, or CSV with a header row): each row with a request id becomes one run tagged `gateway-import`, with its model, bodies, tokens, latency, cost, user, session and custom properties. `uncoil import usage.csv --format usage-csv` brings older spend in from a provider usage CSV (columns such as `timestamp`, `model`, `input_tokens`, `output_tokens` and `cost`): each row with a model becomes one run tagged `usage-import`. `uncoil import logs.jsonl --format portkey-json` reads a Portkey log export: cost is converted from cents (a cost in another currency is left out), logs that share a trace id become one run, the `_user` metadata key becomes the end user, and only logs without an id are skipped. `--format langfuse-json` reads a Langfuse observations export and `--format langsmith-json` reads LangSmith runs saved as JSON (an array, JSON lines or a `runs` array): each step keeps its parent, steps that share a trace id become one run, and failed steps keep their error message. Rows without a request id or model are skipped. Add `--dry-run` to count rows without sending anything. Re-importing the same file does not create duplicates, with either CLI. It stops at the first rejected key (HTTP 401/403) or rate limit (HTTP 429), reads `UNCOIL_API_KEY` like `doctor`, accepts `--key`, `--region`, `--host` and `--json`, and exits 1 if any row failed. Each row counts as one trace on your plan. `uncoil import traces.json --format otlp-json` sends an OTLP/JSON traces export to `/api/otel` as-is, 100 spans per request, and prints how many spans and traces went through; protobuf files are not supported.

`uncoil tail` prints the runs from the last hour, then each new run as it arrives (polled every few seconds, oldest first): start time in UTC, status, name, duration, cost and run id, with the first error under a failed run. Press Ctrl+C to stop. It reads `UNCOIL_API_KEY` like `doctor` and accepts `--key`, `--region`, `--host` and `--json` (one JSON object per line). It uses `GET /api/v1/runs` with `Authorization: Bearer <api key>`.

`uncoil cost <run_id>` prints what a run cost: its ten costliest steps with their share of the total, and how much repeated identical calls wasted. It accepts `--key`, `--region`, `--host` and `--json`, exits 1 when the run is not in your project, and uses `GET /api/v1/runs/{id}/cost` with `Authorization: Bearer <api key>`.
`uncoil rerun <run_id> agent.py:refund_agent` checks a fix: it calls your agent with the request of the failed run and says whether the call that failed gets through now, with the same input. No test file or dataset is needed. Your agent's real tools are called, so it asks first; `--yes` skips the question. `package.module:function` works too. Name the function decorated with `@uncoil.trace_agent` when you can. When the run kept no request (`capture_all_text` is off by default), it offers the newest message in the first model call, and `--newest-message` takes that one without asking. Pass another with `--input`: plain text, or a JSON list of the function's arguments. A request changed by your own `redact` replacement text can't be recognised, so read the call it shows. With `python-dotenv` installed it loads `.env.local` and `.env` for your agent. It exits 1 unless a call of the same step went through with the same input, and the new run shows up in Uncoil. When the input changed, or was not recorded in full in either run, the result is "Not proven", because the tool may have acted on something else. A fix that changes the input on purpose ends there too, so read the two inputs it prints. A call whose answer still holds the error of the failed run is "Not proven" too, when your settings let Uncoil record answers. A step that is a model call is compared by name only. "Passed" shows that the error is gone, not that the result is right: a fix that puts a made-up value in place of the error passes as well. So the command prints what the step and your agent answered. Read both, or save the run to a test set with the right answer as its expected answer. It does not check what your tools did outside Uncoil. One good run can be luck when a model decides the steps, so repeat it before you call the bug fixed.

`uncoil rerun --set "Refund checks" agent.py:refund_agent` runs your agent once for every row of a saved test set, one after the other, and asks once for the whole set. A row added from a failed run passes when the step that failed gets through with the same input. Any other row passes when no step fails, apart from an error that a retry made up for. A row whose run is no longer stored passes only with a matching expected answer; without one it is "Not proven". When a row has an expected answer, what your function returns has to match it too: letter case and spacing don't count, so leave the expected answer empty when a model words it freely. A row without an expected answer is only checked for errors, and the last line says how many of those passed. It exits 1 unless every row passed, so it can stop a CI job. A row with hidden or cut text is not run and counts as not passed. An API key can't read a restricted set.

`uncoil fix <run_id> "what fixed it"` saves a short note (up to 500 characters) on a failed run. Uncoil groups failures by cause, so the next run that fails the same way shows the note as `known_fix` in `GET /api/v1/runs/{runId}`. It reads `UNCOIL_API_KEY` like `doctor` and accepts `--key`, `--region`, `--host` and `--json`.

`uncoil check --release v1.4.0 --max-fail-rate 0.05 --max-p95 8000` reads the runs tagged with a release (or from the last `--since` window, default 24h, at most 7d) and passes or fails them against your limits, so a CI job can stop a bad release. Limits: `--max-fail-rate` (0 to 1), `--max-p95` (milliseconds), `--max-avg-cost` and `--max-cost-per-run` (USD). A check with no runs fails unless you pass `--allow-empty`. A limit that no run has data for (for example `--max-p95` when no run reported a duration) fails with a "no data" reason unless you pass `--allow-missing`. It prints PASS or FAIL with one line per broken limit (`--json` prints the result), and exits 0 on pass, 1 on fail and 2 on bad usage or a rejected key. It reads `UNCOIL_API_KEY` and accepts `--key`, `--region` and `--host`.

`uncoil guard simulate --max-cost 2 --max-steps 50` replays your most recent runs (100 by default, up to 500 with `--last`) against a cost cap and/or a step limit and prints how many runs the guard would have stopped, the estimated spend avoided and the three costliest stops. It is read-only: it only calls `GET /api/v1/runs` with your key and changes nothing. Run summaries hold totals, so the estimate assumes spend grows evenly across a run's steps. It accepts `--key`, `--region`, `--host` and `--json`.

`uncoil runs` lists recent runs, newest first: date and time in UTC, status, duration, cost, run id and name, with the first error (trimmed) under a failed run. `--failed` keeps only failed runs, `--since 30m|24h|7d` sets the window (default 24h), `--limit` sets the count (1 to 20, default 20), and `--json` prints the runs as a JSON array. It also accepts `--key`, `--region` and `--host`, and uses `GET /api/v1/runs`.

`uncoil report <run_id>` prints a Markdown postmortem of one run to paste into an issue or PR: the first failing step, its trimmed error, cost, duration, a link to the run, and the known fix when the host returns one. Payloads are left out; `--include-io` adds the failing step's input and output, each trimmed to 2 KB. It reads `UNCOIL_API_KEY` like `doctor` and accepts `--key`, `--region` and `--host`. It uses `GET /api/v1/runs/{run_id}`.

`uncoil open [run_id]` opens your dashboard in the default browser: the run in the trace viewer when you pass a run id, otherwise the project's runs list. The project comes from `UNCOIL_PROJECT_ID` (read from `.env.local`/`.env` too); without it the dashboard root opens. Use `--print` to print the address instead, and `--region` or `--host` to pick the host.
