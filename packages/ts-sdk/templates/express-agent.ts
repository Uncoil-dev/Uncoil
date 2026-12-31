// An Express endpoint with one traced OpenAI call and a tool, flushed on shutdown.
//
// npm install "@uncoil.dev/sdk" openai express
// Set UNCOIL_API_KEY and OPENAI_API_KEY, run it, then POST { "city": "Oslo" } to http://localhost:3000/weather.
import express from "express";
import OpenAI from "openai";
import { UncoilClient, wrapOpenAI, traceTools, traceAgent, flush } from "@uncoil.dev/sdk";

const uncoil = new UncoilClient({ environment: process.env.NODE_ENV });
const openai = wrapOpenAI(new OpenAI(), { client: uncoil });
const tools = traceTools({ getWeather: async (city: string) => `Sunny in ${city}` }, { client: uncoil });

// traceAgent groups the tool call and model call into one run per request.
const answer = traceAgent(async (city: string) => {
  const weather = await tools.getWeather(city);
  const reply = await openai.chat.completions.create({
    model: "gpt-6-luna",
    messages: [{ role: "user", content: `Say this nicely: ${weather}` }],
  });
  return reply.choices[0].message.content;
}, { name: "weather-endpoint" });

const app = express();
app.use(express.json());

app.post("/weather", async (req, res) => {
  try {
    res.json({ text: await answer(String(req.body?.city ?? "Oslo")) });
  } catch {
    res.status(500).json({ error: "The request failed." });
  }
});

const server = app.listen(Number(process.env.PORT ?? 3000));

// Stop taking requests, then send any buffered traces before the process exits.
process.on("SIGTERM", () => {
  server.close(async () => {
    await flush();
    process.exit(0);
  });
});
