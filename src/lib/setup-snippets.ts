/**
 * The setup code Uncoil shows people, in one place so every screen and email gives the same version.
 * It marks the agent and its tools: with init() alone one agent run arrives as separate runs without tools.
 * No "@/" imports: the email templates that read this also run under plain Node and in Convex.
 */
export const SETUP_HINT = "init() records each model call. Mark your tools and the function that runs your agent too, and one question becomes one run with every step in it.";

/** How to say which customer and chat each run belongs to. */
export const CUSTOMER_IDS_GUIDE = "/docs/tags-and-metadata#set-the-customer-and-chat-for-each-request";

export const SETUP_SNIPPETS = {
  python: {
    install: "pip install uncoil-sdk",
    code: `import uncoil

uncoil.init()  # once, at the top. Reads UNCOIL_API_KEY

# Above each tool your agent can call
@uncoil.observe(type="tool")
def search_orders(email):
    ...  # your code, as it is today

# Above the function that runs your agent
@uncoil.trace_agent(name="my-agent")
def run_agent(question):
    ...  # your code, as it is today

# Does it answer your customers? Drop the line above run_agent and use this
# where you call it, to see runs, cost and failures per customer and per chat:
# client = uncoil.UncoilClient()  # once, at the top
# answer = uncoil.trace_agent(client=client, name="my-agent", end_user_id=customer_id, session_id=chat_id)(run_agent)(question)

# LangChain or LangGraph: init() is enough on its own.
# Others: https://www.uncoil.dev/docs/provider-integrations`,
  },
  typescript: {
    install: "npm install @uncoil.dev/sdk",
    code: `import { init, observe, traceAgent } from "@uncoil.dev/sdk";

const tracing = init(); // once, at the top. Reads UNCOIL_API_KEY

// Around each tool your agent can call
const searchOrders = observe(async function searchOrders(email: string) {
  // your code, as it is today
}, { type: "tool" });

// Around the function that runs your agent
const runAgent = traceAgent(async (question: string) => {
  await tracing.ready; // before the first model call
  // your code, as it is today
}, { name: "my-agent" });

// Does it answer your customers? Leave traceAgent out above and use this
// where you call it, to see runs, cost and failures per customer and per chat:
// const answer = await traceAgent(runAgent, { name: "my-agent", endUserId: customerId, sessionId: chatId })(question);

// Vercel AI SDK: https://www.uncoil.dev/integrations/vercel-ai-sdk
// LangGraph: use its handler alone. Leave out init(), or each call counts twice.
// LangGraph and others: https://www.uncoil.dev/docs/provider-integrations`,
  },
} as const;
