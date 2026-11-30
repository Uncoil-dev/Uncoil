import OpenAI from "openai";
import { UncoilClient, wrapOpenAI, traceTools, traceAgent } from "@uncoil.dev/sdk";

// UNCOIL_API_KEY is read from the environment.
const uncoil = new UncoilClient({ environment: "development" });
const openai = wrapOpenAI(new OpenAI(), { client: uncoil });
const tools = traceTools({ getWeather: async (city: string) => `Sunny in ${city}` }, { client: uncoil });

// traceAgent groups the tool call and model call into one run.
const run = traceAgent(async () => {
  const weather = await tools.getWeather("Oslo");
  const reply = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: `Say this nicely: ${weather}` }],
  });
  console.log(reply.choices[0].message.content);
}, { name: "weather-agent" });

run();
