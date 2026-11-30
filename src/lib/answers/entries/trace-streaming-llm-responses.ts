import type { Answer } from "../types";

export const traceStreamingResponses: Answer = {
  slug: "trace-streaming-llm-responses",
  question: "How do I trace streaming LLM responses and time to first token?",
  title: "Tracing streaming responses and time to first token",
  answer:
    "Wrap your OpenAI or Anthropic client with the Uncoil SDK and keep streaming as you do today. The wrapper watches the stream as you read it, then records one step with the full text, token usage, the finish reason and the time to first token as ttftMs.",
  steps: [
    { heading: "Wrap the client", body: "Use wrapOpenAI or wrapAnthropic in TypeScript, or uncoil.wrap_openai or uncoil.wrap_anthropic in Python. No change to how you read the stream is needed." },
    { heading: "Read the stream to the end", body: "The step is recorded when the stream ends, fails or is cancelled, so it appears after the last chunk rather than when the call returns." },
    { heading: "Open the step in the trace", body: "Check ttftMs for time to first token, latencyMs for the whole call, and the finish reason in the step metadata." },
  ],
  code: [
    {
      label: "TypeScript",
      text: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const openai = wrapOpenAI(new OpenAI());
const stream = await openai.chat.completions.create({
  model: "gpt-4o-mini",
  messages,
  stream: true,
});
for await (const chunk of stream) process.stdout.write(chunk.choices[0]?.delta?.content ?? "");`,
    },
    {
      label: "Python",
      text: `import uncoil
from openai import OpenAI

openai = uncoil.wrap_openai(OpenAI())
stream = openai.chat.completions.create(model="gpt-4o-mini", messages=messages, stream=True)
for chunk in stream:
    print(chunk.choices[0].delta.content or "", end="")`,
    },
  ],
  points: [
    { heading: "Time to first token", body: "ttftMs is the time from the start of the call to the first piece of text. In TypeScript the first tool call chunk also counts. Only the first one is kept." },
    { heading: "Finish reason", body: "The finish reason the provider sends, such as stop, length or max_tokens, is stored as finishReason in the step metadata." },
    { heading: "Cut-off replies", body: "When the finish reason is length or max_tokens, the step gets a truncated tag, so you can filter for answers that hit the token limit." },
    { heading: "Tool calls", body: "In the TypeScript SDK, for OpenAI chat streams, tool call names and arguments are assembled from the chunks and saved as toolCalls in the step metadata." },
    { heading: "Cancelled and failed streams", body: "A stream you stop early is recorded as cancelled with an AbortError. A provider error event or a thrown error closes the step as an error." },
    { heading: "Token usage", body: "For OpenAI chat streams, the wrapper asks for usage in the stream unless you set it yourself, so token counts are filled in. Cost stays zero until you pass calculateCost." },
    { heading: "Stored text is capped", body: "The text kept from a stream is limited to 10,000 characters, and captureOutput set to false stores no output." },
  ],
  link: { href: "/docs/provider-integrations", label: "Read the provider integration docs" },
  related: [
    { href: "/integrations/openai", label: "OpenAI integration" },
    { href: "/answers/trace-llm-calls-without-a-proxy", label: "Tracing without a proxy" },
    { href: "/docs/costs", label: "Track model cost" },
  ],
};
