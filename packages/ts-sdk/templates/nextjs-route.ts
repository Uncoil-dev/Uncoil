// A Next.js route handler with one traced model call.
//
// Save as app/api/chat/route.ts.
// npm install "@uncoil.dev/sdk" openai
// Set UNCOIL_API_KEY and OPENAI_API_KEY in .env.local, then POST { "question": "..." } to /api/chat.
import OpenAI from "openai";
import { UncoilClient, wrapOpenAI, traceAgent, flush } from "@uncoil.dev/sdk";

// Created in server code only, so the key never reaches the browser.
const uncoil = new UncoilClient({ environment: process.env.NODE_ENV });
const openai = wrapOpenAI(new OpenAI(), { client: uncoil });

// traceAgent records the model call inside it as one run.
const answer = traceAgent(async (question: string) => {
  const reply = await openai.chat.completions.create({
    model: "gpt-6-luna",
    messages: [{ role: "user", content: question }],
  });
  return reply.choices[0].message.content;
}, { name: "chat-route" });

export async function POST(request: Request) {
  const { question } = await request.json();
  const text = await answer(String(question));
  // Send the trace before a serverless function can freeze.
  await flush();
  return Response.json({ text });
}
