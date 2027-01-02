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

[![A failed refund-agent run in Uncoil: every step drawn in order with its time and cost, the send_email step marked as timed out, the fix prompt for a coding agent, and the error rate dropping after the fix](public/media/uncoil-demo.gif)](https://www.uncoil.dev/demo/project)

_30 seconds, one failed run from the [live demo](https://www.uncoil.dev/demo/project): every step, its cost, the one that broke, and the fix._

## Your first trace in three lines

```bash
npm install "@uncoil.dev/sdk"            # or: pip install uncoil-sdk
export UNCOIL_API_KEY=uncoil_sk_live_...   # free key, no card
```

```powershell
# Windows PowerShell
$env:UNCOIL_API_KEY="uncoil_sk_live_..."
```

```typescript
import { init } from "@uncoil.dev/sdk";
init(); // every OpenAI and Anthropic call is now a trace
```

Python is `import uncoil; uncoil.init()`. Run your agent once and the trace shows up in seconds. Other setups (OpenTelemetry, the AI gateway, a Claude Code plugin) are in the [Quickstart](#quickstart) below.

## If it helps, star it

Uncoil is MIT licensed and built in the open. A [star on GitHub](https://github.com/Uncoil-dev/Uncoil) helps other agent builders find it. Ideas and bugs go in [Discussions](https://github.com/Uncoil-dev/Uncoil/discussions).

Want to contribute? Start with a [good first issue](https://github.com/Uncoil-dev/Uncoil/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) and read [CONTRIBUTING.md](CONTRIBUTING.md).

```text
capture → diagnose → assign → fix → verify → prevent
```

## What you get

- Traces: nested runs, LLM calls, tool calls, retries and errors in one timeline.
- Costs: spend per run, per model and per release.
- An email when a run fails, on every plan. Alert rules for slow or costly runs, by email or Slack, on Pro and Team.
- Evals: datasets, scores and experiments to test a fix before you ship it.
- Prompt versions and labels, linked to the traces that used them.
- SDKs that fail safe. If Uncoil is down, your agent keeps running. The one exception is the optional remote kill switch, which stops a run it cannot check.

## Quickstart

New here? [Sign up](https://eu.cloud.uncoil.dev/sign-up) and copy your key. Already have an account? Get a key on the [API keys page](https://eu.cloud.uncoil.dev/dashboard/api-keys). The Free plan covers 50k spans a month and needs no card.

### TypeScript

```bash
npm install "@uncoil.dev/sdk"
export UNCOIL_API_KEY=uncoil_sk_live_...
```

```powershell
# Windows PowerShell
$env:UNCOIL_API_KEY="uncoil_sk_live_..."
```

```typescript
import OpenAI from "openai";
import { init } from "@uncoil.dev/sdk";

init(); // traces every OpenAI and Anthropic call, no client wrapping

const openai = new OpenAI();
await openai.chat.completions.create({
  model: "gpt-6-luna",
  messages: [{ role: "user", content: "What is agent observability?" }],
});
```

### Python

```bash
pip install uncoil-sdk
export UNCOIL_API_KEY=uncoil_sk_live_...
```

```powershell
# Windows PowerShell
$env:UNCOIL_API_KEY="uncoil_sk_live_..."
```

```python
import uncoil
from openai import OpenAI

uncoil.init()  # traces every OpenAI, Anthropic and LangChain call, no client wrapping

client = OpenAI()
client.chat.completions.create(
    model="gpt-6-luna",
    messages=[{"role": "user", "content": "What is agent observability?"}],
)
```

### OpenTelemetry

Any OTLP HTTP exporter can send traces with the standard variables:

```bash
export OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=https://eu.cloud.uncoil.dev/api/otel
export OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20uncoil_sk_live_...
export OTEL_EXPORTER_OTLP_PROTOCOL=http/json
```

The endpoint also accepts `http/protobuf`, the default for Python exporters, so `OTEL_EXPORTER_OTLP_PROTOCOL` can stay unset there.

Gzip-compressed bodies (`OTEL_EXPORTER_OTLP_COMPRESSION=gzip`) are accepted; the 4 MB size limit applies after decompression. Other encodings are rejected with 415.

Uncoil ingests traces only. If your exporter shares one endpoint across signals, `/api/otel/v1/logs` and `/api/otel/v1/metrics` accept JSON requests and report every record as rejected, and answer protobuf with a 415, so nothing retries in a loop.

Run it once. Your first trace shows up in the dashboard in seconds. Full guide: [docs/quickstart](https://www.uncoil.dev/docs/quickstart).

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

Already using a framework or provider? One line of setup is usually enough. Each guide has the full copy-paste code.

| Framework | Setup | Guide |
| --- | --- | --- |
| OpenAI, Anthropic (Python) | `uncoil.init()` | [Provider setup](https://www.uncoil.dev/docs/provider-integrations) |
| OpenAI, Anthropic (TypeScript) | `init()` | [Provider setup](https://www.uncoil.dev/docs/provider-integrations) |
| LangChain, LangGraph | `uncoil.init()` (Python) or `callbacks: [new UncoilLangGraphHandler()]` (TypeScript) | [LangChain](https://www.uncoil.dev/integrations/langchain) · [LangGraph](https://www.uncoil.dev/integrations/langgraph) |
| Vercel AI SDK | `wrapLanguageModel({ model, middleware: uncoilMiddleware() as never })` | [Vercel AI SDK](https://www.uncoil.dev/integrations/vercel-ai-sdk) |
| OpenAI Agents SDK, CrewAI, Pydantic AI | `uncoil.init()` plus `@uncoil.trace_agent` | [OpenAI Agents](https://www.uncoil.dev/integrations/openai-agents-sdk) · [CrewAI](https://www.uncoil.dev/integrations/crewai) · [Pydantic AI](https://www.uncoil.dev/integrations/pydantic-ai) |
| Mastra | `exporters: [new UncoilMastraExporter() as never]` | [Mastra](https://www.uncoil.dev/integrations/mastra) |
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

## Run it locally

```bash
git clone --recurse-submodules https://github.com/Uncoil-dev/Uncoil
cd Uncoil
npm ci
npm run dev            # site on http://localhost:3000
npx convex dev         # backend, in a second terminal
```

Before a pull request:

```bash
npm run lint && npm run test:content && npm run build
```

Read [docs/releasing.md](docs/releasing.md) before you publish or deploy.

## Ideas and questions

Ask for a feature or vote on others in [Ideas](https://github.com/Uncoil-dev/Uncoil/discussions/categories/ideas), and ask setup questions in [Q&A](https://github.com/Uncoil-dev/Uncoil/discussions/categories/q-a). The most-voted ideas shape what gets built next.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), including the rules for AI-assisted pull requests.

## Security

API keys are hashed on the server and shown once. Common secret patterns in inputs and outputs are removed before traces are stored. Do not put secrets or personal data in trace metadata. See the [security page](https://www.uncoil.dev/security). To report a problem, email [security@uncoil.dev](mailto:security@uncoil.dev).

## License

[MIT](LICENSE)
