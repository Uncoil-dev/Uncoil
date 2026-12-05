import { GoogleGenAI } from "@google/genai";
import { UncoilClient, wrapGoogleGenAI, traceTools, traceAgent } from "@uncoil.dev/sdk";

const uncoil = new UncoilClient({ environment: "development" });
const ai = wrapGoogleGenAI(new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }), { client: uncoil });
const tools = traceTools({ getWeather: async (city: string) => `Sunny in ${city}` }, { client: uncoil });

// traceAgent groups the tool call and model call into one run.
const run = traceAgent(async () => {
  const weather = await tools.getWeather("Oslo");
  const reply = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: `Say this nicely: ${weather}`,
  });
  console.log(reply.text);
}, { name: "weather-agent" });

run();
