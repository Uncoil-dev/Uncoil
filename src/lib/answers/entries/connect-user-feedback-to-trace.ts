import type { Answer } from "../types";

export const connectUserFeedbackToTrace: Answer = {
  slug: "connect-user-feedback-to-trace",
  question: "How do I connect user thumbs-up and thumbs-down to the exact trace?",
  title: "Connecting user feedback to the exact trace",
  answer:
    "Return the run id to the client with the answer, then send it back with the thumb. Your server calls feedback with that trace id, the value and a kind, and the rating shows on the run that produced the answer.",
  steps: [
    { heading: "Return the run id with the answer", body: "Read currentRunId() inside the traced function in TypeScript, or last_run_id() after the call in Python, and include it in the response your client receives." },
    { heading: "Send it back with the click", body: "When the user clicks thumbs-up or thumbs-down, post the run id and the value to your own endpoint." },
    { heading: "Record the feedback", body: "Call feedback(traceId, value, { kind }) in TypeScript or feedback(trace_id, value, kind=...) in Python. The Python client needs project_id set." },
    { heading: "Add a dedupeKey", body: "Pass dedupeKey in TypeScript or dedupe_key in Python, for example the run id plus the user id, so repeat clicks do not create extra entries." },
  ],
  code: [
    {
      label: "TypeScript",
      text: `import { UncoilClient, traceAgent, currentRunId } from "@uncoil.dev/sdk";

const uncoil = new UncoilClient();

const answer = traceAgent(async (question: string) => {
  const text = await runAgent(question);
  return { text, traceId: currentRunId() };
});

// In the endpoint that receives the thumb:
uncoil.feedback(traceId, thumbsUp, {
  kind: "thumb",
  endUserId: userId,
  dedupeKey: \`\${traceId}:\${userId}\`,
});`,
    },
    {
      label: "Python",
      text: `import uncoil

client = uncoil.UncoilClient(project_id="YOUR_PROJECT_ID")

@uncoil.trace_agent(client=client)
def answer(question):
    return run_agent(question)

text = answer(question)
trace_id = uncoil.last_run_id()  # return this to the client with text

# In the endpoint that receives the thumb:
client.feedback(trace_id, thumbs_up, kind="thumb", end_user_id=user_id, dedupe_key=f"{trace_id}:{user_id}")`,
    },
  ],
  points: [
    { heading: "Feedback is fire-and-forget", body: "A failed feedback request is reported through the SDK error handler and never breaks your app." },
    { heading: "Pin it to a step", body: "Pass spanId in TypeScript or span_id in Python to attach the rating to one step instead of the whole run." },
    { heading: "Typed scores", body: "Use score for named metrics such as correctness. Use feedback for what the user clicked." },
  ],
  link: { href: "/docs/feedback-and-scores", label: "Read about feedback and scores" },
  related: [
    { href: "/answers/debug-failing-ai-agent-run", label: "Debug a failing agent run" },
    { href: "/docs/quickstart", label: "Quickstart" },
  ],
};
