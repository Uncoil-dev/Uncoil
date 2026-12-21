# SDK compatibility lab

Runs the TypeScript SDK integrations against the real framework packages. Nothing leaves the machine:
a local server stands in for the model provider (OpenAI chat completions, OpenAI responses and Anthropic messages,
streamed and not) and a second local server stands in for `POST /api/ingest`, running the app's own
payload validation on every span it receives.

Covered: OpenAI SDK, Anthropic SDK, Vercel AI SDK (OpenAI and Anthropic providers), Mastra agents and
LangChain.js with LangGraph. Each suite checks the spans that actually arrive: usage, cost, parent links, tool
calls, errors, cancellation, redaction and flushing.

```
cd packages/ts-sdk/compat
npm ci
npm test
```

The framework versions are pinned by `package-lock.json`, separate from the SDK's own dev dependencies, so the
published package stays free of them. `helpers.ts` holds the mock servers; a test queues the replies it wants
with `provider.reset(...)` and reads what the framework sent from `provider.requests`.
