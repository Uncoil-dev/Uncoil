<p align="center">
  <a href="https://www.uncoil.dev"><img src="docs/images/readme-banner.png" alt="Uncoil: see where your AI agent failed" width="100%"></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@uncoil.dev/sdk"><img alt="npm" src="https://img.shields.io/npm/v/@uncoil.dev/sdk?label=%40uncoil.dev%2Fsdk"></a>
  <a href="https://pypi.org/project/uncoil-sdk/"><img alt="PyPI" src="https://img.shields.io/pypi/v/uncoil-sdk?label=uncoil-sdk"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-black"></a>
  <a href="https://github.com/Uncoil-dev/Uncoil/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/Uncoil-dev/Uncoil?style=flat&color=f4d44d&labelColor=090909"></a>
</p>

**Uncoil is AI agent tracing for developers, at [uncoil.dev](https://www.uncoil.dev). It shows the exact step where your AI agent failed, what the run cost, and a prompt to fix it.**

[Open the live demo](https://www.uncoil.dev/demo/project) · [Start free](https://eu.cloud.uncoil.dev/sign-up) · [Docs](https://www.uncoil.dev/docs) · [Blog](https://www.uncoil.dev/blog) · [Status](https://www.uncoil.dev/status) · [LinkedIn](https://www.linkedin.com/company/uncoil-dev) · [X](https://x.com/uncoil_dev)

[![A failed run in Uncoil: the steps of a refund agent in order, the lookup_order tool marked as timed out, its error and input on the right, and a Copy fix button](docs/images/readme-failed-run.png)](https://www.uncoil.dev/demo/project)

_A failed run in the [live demo](https://www.uncoil.dev/demo/project), which needs no account. The data is made up, the screen is the real one._

## What you get

- Traces: nested runs, LLM calls, tool calls, retries and errors in one timeline.
- Costs: spend per run, per model and per release.
- Alerts when a run fails, slows down or costs too much.
- Evals: datasets, scores and experiments to test a fix before you ship it.
- Prompt versions and labels, linked to the traces that used them.
- SDKs that fail safe. If Uncoil is down, your agent keeps running. The one exception is the optional remote kill switch, which stops a run it cannot check.

## Quickstart

[Sign up](https://eu.cloud.uncoil.dev/sign-up) and copy your key, or take one from the [API keys page](https://eu.cloud.uncoil.dev/dashboard/api-keys). The Free plan covers 50k spans a month and needs no card.

```bash
export UNCOIL_API_KEY=uncoil_sk_live_...
export OPENAI_API_KEY=sk-...
```

```powershell
# Windows PowerShell
$env:UNCOIL_API_KEY="uncoil_sk_live_..."
$env:OPENAI_API_KEY="sk-..."
```

### TypeScript

```bash
npm install "@uncoil.dev/sdk" openai
```

Save this as `agent.mjs` and run `node agent.mjs`:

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

### Python

```bash
pip install uncoil-sdk openai
```

Save this as `agent.py` and run `python agent.py`:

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

The run shows up in the dashboard in seconds as `support-agent`, with the tool call and the model call as its steps. In your own agent, keep `init()`, wrap the function that runs the agent, and mark its tools the same way. No run? `npx "@uncoil.dev/sdk" doctor` or `uncoil doctor` checks the key and the connection. Full guide: [docs/quickstart](https://www.uncoil.dev/docs/quickstart).

### OpenTelemetry

Any OTLP HTTP exporter can send traces, as protobuf or JSON:

```bash
export OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=https://eu.cloud.uncoil.dev/api/otel
export OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20uncoil_sk_live_...
```

Uncoil takes traces only, no logs or metrics. Limits and formats are in the [OpenTelemetry guide](https://www.uncoil.dev/docs/integrations).

### AI gateway (no code changes)

Point an OpenAI or Anthropic client at Uncoil and every call becomes a trace with its model, tokens, cost and caller. Your provider key is passed through to the provider and never stored; your Uncoil key goes in the `x-uncoil-key` header.

```bash
# Claude Code
export ANTHROPIC_BASE_URL=https://eu.cloud.uncoil.dev/api/gateway/anthropic
export ANTHROPIC_CUSTOM_HEADERS="x-uncoil-key: uncoil_sk_live_..."
```

OpenAI clients use `https://eu.cloud.uncoil.dev/api/gateway/openai/v1` as their base URL. Add `x-uncoil-user` to name who made the call, and `x-uncoil-session` to group calls.

### Claude Code plugin

Let Claude Code set up and debug tracing for you:

```text
/plugin marketplace add Uncoil-dev/skill
/plugin install uncoil@uncoil
```

See [Uncoil plugin for Claude Code](https://www.uncoil.dev/docs/claude-plugin).

## Works with your framework

Each guide has the full code to copy.

| Framework | Setup | Guide |
| --- | --- | --- |
| OpenAI, Anthropic (Python) | `uncoil.init()` | [Provider setup](https://www.uncoil.dev/docs/provider-integrations) |
| OpenAI, Anthropic (TypeScript) | `init()` | [Provider setup](https://www.uncoil.dev/docs/provider-integrations) |
| LangChain, LangGraph | `uncoil.init()` (Python) or `callbacks: [new UncoilLangGraphHandler()]` (TypeScript) | [LangChain](https://www.uncoil.dev/integrations/langchain) · [LangGraph](https://www.uncoil.dev/integrations/langgraph) |
| Vercel AI SDK | `uncoilMiddleware()` on your model | [Vercel AI SDK](https://www.uncoil.dev/integrations/vercel-ai-sdk) |
| OpenAI Agents SDK, CrewAI, Pydantic AI | `uncoil.init()` plus `@uncoil.trace_agent` | [OpenAI Agents](https://www.uncoil.dev/integrations/openai-agents-sdk) · [CrewAI](https://www.uncoil.dev/integrations/crewai) · [Pydantic AI](https://www.uncoil.dev/integrations/pydantic-ai) |
| Mastra | `new UncoilMastraExporter()` in `exporters` | [Mastra](https://www.uncoil.dev/integrations/mastra) |
| Anything with OpenTelemetry | OTLP over HTTP (protobuf or JSON) | [OpenTelemetry](https://www.uncoil.dev/docs/integrations) |

All guides: [uncoil.dev/integrations](https://www.uncoil.dev/integrations). Runnable starters: [TypeScript](packages/ts-sdk/templates) and [Python](packages/python-sdk/templates).

## How it works

```text
SDK / OpenTelemetry → /api/ingest
                    → ClickHouse         raw spans and analytics
                    → Convex             projects, run summaries, alerts, evals
                    → background queue   checks and alerts
                    → dashboard
```

Read your data back with the API key: `GET /api/v1` lists every endpoint, for example `/api/v1/runs` and `/api/v1/users/costs` (cost per end user, JSON or CSV).

## This repository

| Folder | What it holds |
| --- | --- |
| `src/` | Website, dashboard, and API (Next.js) |
| `convex/` | App backend and database |
| `packages/ts-sdk/` | TypeScript SDK, `@uncoil.dev/sdk` on npm |
| `packages/python-sdk/` | Python SDK, `uncoil-sdk` on PyPI |
| `packages/playwright/` | Playwright test helper |
| `content/blog/` | Blog posts, its own repo: [Uncoil-dev/blog](https://github.com/Uncoil-dev/blog) |
| `content/docs/` | Docs, its own repo: [Uncoil-dev/docs](https://github.com/Uncoil-dev/docs) |
| `docs/` | Internal runbooks and specs |

## Run it yourself

To look around or change the code, you need Node 22.12 or newer:

```bash
git clone --recurse-submodules https://github.com/Uncoil-dev/Uncoil
cd Uncoil
npm ci
cp .env.local.example .env.local   # placeholders; every page shows an error without them
npm run dev
```

The website, docs and demo dashboard then work on http://localhost:3000, without an account.

Signing in and recording runs on your own servers also needs Convex, ClickHouse, Redis and Inngest. The [self-hosting guide](https://www.uncoil.dev/docs/self-hosting) has the steps. A self-hosted copy has no plan limits and no license key.

## Ideas and questions

Ask for a feature or vote on others in [Ideas](https://github.com/Uncoil-dev/Uncoil/discussions/categories/ideas), and ask setup questions in [Q&A](https://github.com/Uncoil-dev/Uncoil/discussions/categories/q-a). The most-voted ideas shape what gets built next.

## Contributing

Start with a [good first issue](https://github.com/Uncoil-dev/Uncoil/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) and read [CONTRIBUTING.md](CONTRIBUTING.md), including the rules for AI-assisted pull requests. A [star](https://github.com/Uncoil-dev/Uncoil) helps other developers find Uncoil.

## Security

API keys are hashed on the server and shown once. Common secret patterns in inputs and outputs are removed before traces are stored. Do not put secrets or personal data in trace metadata. See the [security page](https://www.uncoil.dev/security). To report a problem, email [security@uncoil.dev](mailto:security@uncoil.dev).

## License

[MIT](LICENSE)
