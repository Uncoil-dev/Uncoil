/**
 * The setup code Uncoil shows people, in one place so every setup screen gives the same version.
 * It marks the agent and its tools: with init() alone one agent run arrives as separate runs without tools.
 * No "@/" imports: the homepage code that reads this is also tested under plain Node.
 */
import { CLAUDE_AGENT_CODE } from "./claude-agent-setup.ts";
import { NEXTJS_CODE } from "./nextjs-setup.ts";
import { GUIDE_MODELS } from "./guide-models.ts";

export const SETUP_HINT = "init() records each model call. Mark your tools and the function that runs your agent too, and one question becomes one run with every step in it.";

/** init(), the agent and its tools: what makes one question one run. */
export const ONE_RUN_CODE = {
  python: `import uncoil

uncoil.init()  # once, at the top. Reads UNCOIL_API_KEY

# Above each tool your agent can call
@uncoil.observe(type="tool")
def search_orders(email):
    ...  # your code, as it is today

# Above the function that runs your agent. One that yields its answer works too
@uncoil.trace_agent(name="my-agent")
def run_agent(question):
    ...  # your code, as it is today

# LangGraph: init() is enough on its own.
# LangChain in your own loop: leave out uncoil.init(), and observe on @tool functions,
# or those steps count twice.
# Add trace_agent, and pass this to each model and tool call:
#   config={"callbacks": [uncoil.langgraph_callback()]}
# Others: https://www.uncoil.dev/docs/provider-integrations`,
  typescript: `import { init, observe, traceAgent } from "@uncoil.dev/sdk";

const tracing = init(); // once, at the top. Reads UNCOIL_API_KEY

// Around each tool your agent can call. Use await when you call it
const searchOrders = observe(async function searchOrders(email: string) {
  // your code, as it is today
}, { type: "tool" });

// Around the function that runs your agent. If it streams, use an async function* that yields
const runAgent = traceAgent(async (question: string) => {
  await tracing.ready; // before the first model call
  // your code, as it is today
}, { name: "my-agent" });

// Vercel AI SDK: https://www.uncoil.dev/integrations/vercel-ai-sdk
// LangGraph: use its handler alone. Delete both lines with tracing, or each call counts twice.
// LangGraph and others: https://www.uncoil.dev/docs/provider-integrations`,
} as const;

/** How to say which customer and chat a run belongs to. The wrapper's options are fixed when it wraps, so ids that change per request need a wrap per request. */
export const CUSTOMER_IDS_CALL = {
  python: 'uncoil.trace_agent(client=client, name="my-agent", end_user_id=customer_id, session_id=chat_id)(run_agent)(question)',
  typescript: 'traceAgent(runAgent, { name: "my-agent", endUserId: customerId, sessionId: chatId })(question)',
} as const;

const CUSTOMER_IDS_CODE = {
  python: `# Does it answer your customers? Drop the trace_agent line above run_agent and use this
# where you call it, to see runs, cost and failures per customer and per chat:
#   client = uncoil.UncoilClient()  # once, at the top
#   answer = ${CUSTOMER_IDS_CALL.python}
# Put await before uncoil.trace_agent if run_agent is async.`,
  typescript: `// Does it answer your customers? Leave traceAgent out above and use this
// where you call it, to see runs, cost and failures per customer and per chat:
//   const answer = await ${CUSTOMER_IDS_CALL.typescript};`,
} as const;

/** The same code with the cases that need something else, for the setup screens. */
export const SETUP_SNIPPETS = {
  python: { install: "pip install uncoil-sdk", code: `${ONE_RUN_CODE.python}\n\n${CUSTOMER_IDS_CODE.python}\n\n# Gemini: init() does not see it. Wrap the client instead:\n#   client = uncoil.wrap_google_genai(genai.Client())\n\n${CLAUDE_AGENT_CODE.python}` },
  typescript: { install: "npm install \"@uncoil.dev/sdk\"", code: `${ONE_RUN_CODE.typescript}\n\n${CUSTOMER_IDS_CODE.typescript}\n\n// Gemini: init() does not see it. Wrap the client instead:\n//   const ai = wrapGoogleGenAI(new GoogleGenAI({ apiKey }));\n\n${NEXTJS_CODE}\n\n${CLAUDE_AGENT_CODE.typescript}` },
} as const;

type Lang = keyof typeof SETUP_SNIPPETS;

const FLUSH = {
  python: "# Sends the last steps, also when your script crashes\natexit.register(uncoil.flush)",
  typescript: `// End a script with this: it sends the last steps, also after an error.
// A server doesn't need it
runAgent("your question").finally(() => flush());`,
} as const;

const AGENT = {
  python: ONE_RUN_CODE.python.slice(ONE_RUN_CODE.python.indexOf("# Above each tool"), ONE_RUN_CODE.python.indexOf("\n\n# LangGraph")).replace("agent. It must", "agent.\n# It must"),
  typescript: ONE_RUN_CODE.typescript.slice(ONE_RUN_CODE.typescript.indexOf("// Around each tool"), ONE_RUN_CODE.typescript.indexOf("\n\n// Vercel")).replace("agent. It must", "agent.\n// It must"),
} as const;

/** Without init() there is nothing to wait for before the first model call. */
const AGENT_WITHOUT_INIT = AGENT.typescript.replace(/^ {2}await tracing\.ready;.*\n/m, "");

/** The same tracer without the comment marks, for someone who picked the Claude Agent SDK. */
const claudeAgent = (lang: Lang) => CLAUDE_AGENT_CODE[lang].split("\n").slice(1).map((line) => line.replace(/^(#|\/\/) {3}/, "")).join("\n");

/** Model calls no wrapper sees: the person marks the call and passes the model and tokens on. */
const MODEL_STEP = {
  python: `with uncoil.span("model", type="llm", input=question) as step:
    reply = ...  # your model call, as it is today
    step.set_output(reply.text)
    step.set(model="your-model", input_tokens=..., output_tokens=...)  # from the reply, for the cost`,
  typescript: `const reply = await span("model", async (step) => {
  const answer = await callYourModel(question); // your model call, as it is today
  step.set({ model: "your-model", inputTokens: 0, outputTokens: 0 }); // from the reply, for the cost
  return answer;
}, { type: "llm", input: question });`,
} as const;

/** What to install for the by-hand setup. The Python extra brings the terminal sign-in. */
export const INSTALL_COMMANDS = {
  python: 'pip install "uncoil-sdk[login]"',
  typescript: "npm install \"@uncoil.dev/sdk\"",
} as const;

/** init(), the tools and the agent, in as few lines as still make one question one run. */
const SHORT_CODE = {
  python: `import uncoil
uncoil.init()  # once, at the top

@uncoil.observe(type="tool")  # above each tool
def search_orders(email): ...

@uncoil.trace_agent(name="my-agent")  # above your agent
def run_agent(question): ...`,
  // No await at the top level: a CommonJS project can't run it.
  typescript: `import { init, observe, traceAgent } from "@uncoil.dev/sdk";
const tracing = init(); // once, at the top
const search = observe(searchOrders, { type: "tool" });
const run = traceAgent(async (question: string) => {
  await tracing.ready;
  return runAgent(question);
}, { name: "my-agent" });
// call search and run in place of your own functions`,
  // Next.js bundles the model libraries, so init() needs its own file and the libraries have to stay outside the bundle.
  nextjs: `// instrumentation.ts, next to your app folder
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { init } = await import("@uncoil.dev/sdk");
  await init().ready;
}

// next.config.ts, inside nextConfig
serverExternalPackages: [
  "@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk",
],

// where your agent is
import { observe, traceAgent } from "@uncoil.dev/sdk";
const search = observe(searchOrders, { type: "tool" });
const run = traceAgent(runAgent, { name: "my-agent" });
// call search and run in place of your own functions`,
} as const;

type LibrarySetup = { id: string; label: string; code: string };

const LIBRARIES: Record<Lang, readonly LibrarySetup[]> = {
  python: [
    { id: "openai", label: "OpenAI, Anthropic", code: SHORT_CODE.python },
    {
      id: "gemini",
      label: "Gemini",
      code: `import atexit
import uncoil
from google import genai

# Wrap the client you have
client = uncoil.wrap_google_genai(genai.Client())

${FLUSH.python}

${AGENT.python}

# Using client.chats, or the older google-generativeai package? Keep that client
# as it is, and put each call in a step instead:
#   with uncoil.span("gemini", type="llm", input=question) as step:
#       reply = chat.send_message(question)
#       step.set_output(reply.text)
#       used = reply.usage_metadata
#       step.set(model="${GUIDE_MODELS.gemini}", input_tokens=used.prompt_token_count,
#                output_tokens=used.candidates_token_count)`,
    },
    {
      id: "langchain",
      label: "LangChain",
      code: `import atexit
import uncoil

${FLUSH.python}

# Above the function that runs your agent. One that yields its answer works too
@uncoil.trace_agent(name="my-agent")
def run_agent(question):
    tracing = {"callbacks": [uncoil.langgraph_callback()]}
    ...  # your code. Give each model and tool call config=tracing,
    #      like llm.invoke(messages, config=tracing)

# Don't add uncoil.init() or observe to this, or steps count twice.
# LangGraph: uncoil.init() at the top is enough, in place of all this.`,
    },
    { id: "claude", label: "Claude Agent SDK", code: `import uncoil\n\n${claudeAgent("python")}` },
    {
      id: "other",
      label: "Other",
      code: `import atexit
import uncoil

${FLUSH.python}

${AGENT.python}

# Around each model call
${MODEL_STEP.python}

# Agent frameworks: https://www.uncoil.dev/docs/provider-integrations`,
    },
  ],
  typescript: [
    { id: "openai", label: "OpenAI, Anthropic", code: SHORT_CODE.typescript },
    {
      id: "gemini",
      label: "Gemini",
      code: `import { GoogleGenAI } from "@google/genai";
import { flush, observe, traceAgent, wrapGoogleGenAI } from "@uncoil.dev/sdk";

// Wrap the client you have. This one reads GEMINI_API_KEY by itself
const ai = wrapGoogleGenAI(new GoogleGenAI({}));

${AGENT_WITHOUT_INIT}

${FLUSH.typescript}

// ai.chats is not recorded. Use ai.models, or put each chat call in a step: see Other`,
    },
    {
      id: "vercel",
      label: "Vercel AI SDK",
      code: `import { wrapLanguageModel } from "ai";
import { flush, traceAgent, traceTools, uncoilMiddleware } from "@uncoil.dev/sdk";

// Wrap the model you have
const model = wrapLanguageModel({
  model: openai("gpt-6-luna"),
  middleware: uncoilMiddleware() as never,
});

// Wrap the tools you have
const tools = traceTools({ searchOrders });

// Around the function that runs your agent
const runAgent = traceAgent(async (question: string) => {
  // your generateText or streamText call, as it is today, with this model and these tools
}, { name: "my-agent" });

${FLUSH.typescript}`,
    },
    {
      id: "langchain",
      label: "LangChain",
      code: `import { UncoilLangGraphHandler } from "@uncoil.dev/sdk";

// Pass the handler where you call your chain or graph. Don't add init(), or each call counts twice
await graph.invoke(input, { callbacks: [new UncoilLangGraphHandler()] });`,
    },
    { id: "claude", label: "Claude Agent SDK", code: claudeAgent("typescript") },
    {
      id: "other",
      label: "Other",
      code: `import { flush, observe, span, traceAgent } from "@uncoil.dev/sdk";

${AGENT_WITHOUT_INIT}

// Around each model call
${MODEL_STEP.typescript}

${FLUSH.typescript}

// Agent frameworks: https://www.uncoil.dev/docs/provider-integrations`,
    },
  ],
};

/** The setup code for one model library at a time, so nobody has to read past the code for the others. */
export const LIBRARY_SETUPS: Record<Lang | "nextjs", readonly LibrarySetup[]> = {
  ...LIBRARIES,
  nextjs: LIBRARIES.typescript.map((item) => (item.id === "openai" ? { ...item, code: SHORT_CODE.nextjs } : item)),
};
