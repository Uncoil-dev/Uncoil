import type { Answer } from "../types";

export const missingSpansInServerless: Answer = {
  slug: "missing-spans-in-serverless-functions",
  question: "Why are the last spans missing when my agent runs in a serverless function?",
  title: "Missing spans in serverless functions",
  answer:
    "The SDKs send spans in the background, and a serverless handler or short script can finish before those sends do. Call flush before you return: await flush() in TypeScript, uncoil.flush() in Python. The last spans of the run then reach Uncoil.",
  code: [
    {
      label: "TypeScript",
      text: `import { flush } from "@uncoil.dev/sdk";

export async function POST(request: Request) {
  const answer = await runAgent(await request.json());
  await flush(); // waits up to 5 seconds by default
  return Response.json(answer);
}`,
    },
    {
      label: "Python",
      text: `import uncoil

def handler(event, context):
    answer = run_agent(event)
    uncoil.flush()  # waits up to 10 seconds by default
    return answer`,
    },
  ],
  table: {
    caption: "Default flush timeouts",
    columns: ["SDK", "Call", "Default wait"],
    rows: [
      ["TypeScript", "flush(timeoutMs)", "5 seconds"],
      ["Python", "uncoil.flush(timeout)", "10 seconds"],
      ["Python", "automatic flush at interpreter exit", "2 seconds"],
    ],
  },
  points: [
    { heading: "Why spans go missing", body: "Tracing never blocks your code on the network. If the process ends or is frozen right after the response, sends still in flight are lost." },
    { heading: "Check the return value", body: "flush resolves to true once every pending span is sent, and to false if some were still waiting when the timeout passed. Pass a longer timeout if you see false." },
    { heading: "Python scripts", body: "A plain script gets up to two seconds at exit on its own. Workers and handlers that are frozen between requests do not exit, so call flush there." },
  ],
  link: { href: "/docs/troubleshooting", label: "Read the troubleshooting guide" },
  related: [
    { href: "/docs/typescript", label: "TypeScript SDK docs" },
    { href: "/docs/python", label: "Python SDK docs" },
  ],
};
