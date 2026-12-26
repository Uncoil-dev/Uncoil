import Anthropic from "@anthropic-ai/sdk";
import { UncoilClient, wrapAnthropic, traceTools, traceAgent } from "@uncoil.dev/sdk";

const uncoil = new UncoilClient({ environment: "development" });
const anthropic = wrapAnthropic(new Anthropic(), { client: uncoil });
const tools = traceTools({ getWeather: async (city: string) => `Sunny in ${city}` }, { client: uncoil });

// traceAgent groups the tool call and model call into one run.
const run = traceAgent(async () => {
  const weather = await tools.getWeather("Oslo");
  const reply = await anthropic.messages.create({
    model: "claude-haiku-5-5",
    max_tokens: 2000,
    messages: [{ role: "user", content: `Say this nicely: ${weather}` }],
  });
  // The model may think first, so print only the text blocks.
  for (const block of reply.content) if (block.type === "text") console.log(block.text);
}, { name: "weather-agent" });

run();
