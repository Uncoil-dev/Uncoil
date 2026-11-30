import type { Answer } from "../types";

export const traceRagPipeline: Answer = {
  slug: "trace-a-rag-pipeline",
  question: "How do I trace a RAG pipeline and see which retrieval step failed?",
  title: "Tracing a RAG pipeline",
  answer:
    "Record retrieval as its own step, separate from the model call. Give the retrieval step the query, the chunk ids and their scores, then record the model call that used those chunks. When an answer is wrong, the trace shows whether the wrong chunks came back or the model misused good ones.",
  steps: [
    { heading: "Record the query", body: "Pass the search query as the input of the retrieval step, so you can see exactly what was looked up and not only what the user asked." },
    { heading: "Record a retrieval span", body: "Wrap the lookup in a span of type retrieval. Return the chunk ids and scores so they appear as the step's output." },
    { heading: "Record the model call that used them", body: "Wrap the model call in an llm span next to the retrieval step, with the chunks in its input. Compare the two spans to see which part failed." },
  ],
  code: [
    {
      label: "TypeScript",
      text: `import { span, traceAgent } from "@uncoil.dev/sdk";

export const answerQuestion = traceAgent(async (question: string) => {
  const chunks = await span(
    "search-docs",
    async () => {
      const hits = await vectorSearch(question);
      return hits.map((h) => ({ id: h.id, score: h.score }));
    },
    { type: "retrieval", input: question },
  );

  return span(
    "answer",
    async (step) => {
      const reply = await callModel(question, chunks);
      step.set({
        model: "your-model-id",
        inputTokens: reply.usage.input,
        outputTokens: reply.usage.output,
      });
      return reply.text;
    },
    { type: "llm", input: { question, chunks } },
  );
});`,
    },
  ],
  points: [
    { heading: "Wrong chunks or wrong answer", body: "If the retrieval span returned low scores or unrelated chunk ids, fix retrieval. If the right chunks came back and the reply still ignored them, look at the prompt and the model." },
    { heading: "Filter by span type", body: "Retrieval is a documented span type, so you can filter traces to retrieval steps and compare scores across runs." },
  ],
  link: { href: "/docs/trace-anatomy", label: "Trace anatomy" },
  related: [
    { href: "/glossary/rag", label: "RAG (retrieval-augmented generation)" },
    { href: "/docs/typescript", label: "TypeScript SDK" },
  ],
};
