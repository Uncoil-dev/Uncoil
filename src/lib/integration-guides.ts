import { GUIDE_MODELS } from "./guide-models.ts";
import type { IntegrationPage, IntegrationStep } from "./seo-pages";

/**
 * Setup guides for the providers and frameworks that do not have a hand-written page in seo-pages.ts.
 * src/lib/seo-pages.test.ts checks their structure (unique slugs, steps with code, the placeholder key);
 * the snippets themselves are not executed, so keep them in step with the SDK APIs by hand.
 * Where the SDK has no direct wrapper for a library, the guide says so and uses a manual step instead.
 */

export const KEY_STEP: IntegrationStep = {
  title: "Set your project key",
  body: "Create a project in Uncoil, copy its API key and put it in the environment where your code runs. Use the line for your terminal, or save UNCOIL_API_KEY=... in a .env.local file in the folder you run from. The SDK reads it from there, so nothing is hard-coded.",
  language: "bash",
  code: `# macOS and Linux
export UNCOIL_API_KEY="uncoil_sk_live_..."

# Windows PowerShell
$env:UNCOIL_API_KEY="uncoil_sk_live_..."`,
  time: "1 min",
};

export const verify = (name: string): IntegrationStep => ({
  title: "Run it once and look",
  body: `Run your code one time, then open the Tracing page of your project. ${name} shows up as a run with its steps in order, plus the tokens, time and any error for each call.`,
  time: "1 min",
});

const COST_NOTE = {
  title: "About cost",
  body: "Uncoil records the tokens the provider returns and prices them from public list prices, which it reads again through the day, so cost shows from the first trace. For your exact price plan, save your own prices in the project settings or give the wrapper your rates with calculate_cost (Python) or calculateCost (TypeScript).",
};

const LABEL_NOTE = {
  title: "Shown with the OpenAI label",
  body: "The wrapper reads the OpenAI call format, so calls are labeled as OpenAI-style in the trace. The model name you send is always the one shown, so you can still tell models apart.",
};

const openAiCompatibleFaq = (name: string) => ({
  q: `Does tracing ${name} change my requests or responses?`,
  a: "No. The wrapper passes your call straight through and records a copy. Your request, the response and any error reach your code unchanged.",
});

export const integrationGuides: readonly IntegrationPage[] = [
  {
    slug: "langchain",
    name: "LangChain",
    title: "Trace LangChain chains and agents",
    description: "Trace LangChain chains, retrievers, tools and model calls in Uncoil with one callback handler, in Python or TypeScript.",
    answer: "To trace LangChain with Uncoil, pass the Uncoil callback handler in the callbacks list of your chain or agent. Every chain, model call and tool call becomes a span in one trace, with tokens and timing.",
    captures: ["One trace per chain or agent run", "Model calls with tokens and time to first token", "Tool calls with input and output", "Errors and retries in order"],
    language: "python",
    code: `import uncoil

uncoil.init()  # once, at startup

chain.invoke({"question": "What changed in the last release?"})`,
    steps: [
      { title: "Install", body: "The callback handler lives in an optional part of the Python SDK, so LangChain stays your only extra dependency.", language: "bash", code: `pip install "uncoil-sdk[langgraph]" langchain-core

# for the TypeScript step
npm install "@uncoil.dev/sdk" @langchain/core`, time: "1 min" },
      KEY_STEP,
      { title: "Switch tracing on", body: "Call init() once at startup. From then on every LangChain and LangGraph run in the process is traced, with no callbacks to pass around.", language: "python", code: `import uncoil

uncoil.init()  # once, at startup

result = chain.invoke({"question": "What changed in the last release?"})`, time: "1 min" },
      { title: "Or pass the handler yourself", body: "Prefer to trace one chain only? Add the handler to the callbacks of any runnable: a chain, a retriever, an agent or a LangGraph graph. Child steps inherit it, so you add it once at the top. Use init() or the handler for the same run, not both.", language: "python", code: `import uncoil

handler = uncoil.langgraph_callback(name="my-agent")  # the name of the run

# agent comes from create_agent in the langchain package
result = agent.invoke(
    {"messages": [{"role": "user", "content": "Summarize today's failed runs"}]},
    config={"callbacks": [handler]},
)`, time: "1 min" },
      { title: "In TypeScript", body: "The TypeScript SDK ships a matching handler. It needs no extra LangChain package of its own.", language: "typescript", code: `import { UncoilLangGraphHandler } from "@uncoil.dev/sdk";

const result = await chain.invoke(
  { question: "What changed in the last release?" },
  { callbacks: [new UncoilLangGraphHandler({ name: "my-chain" })] },
);`, time: "1 min" },
      verify("Your chain"),
    ],
    notes: [
      { title: "Same handler as LangGraph", body: "LangChain and LangGraph use the same callback system, so this is the same handler as on the LangGraph page. Use that page if you build graphs with several nodes." },
      { title: "Wrapping a run in your own step", body: "If you call the chain from inside an Uncoil run or step, the chain joins that run instead of starting a new one." },
    ],
    doc: "python",
    faq: [
      { q: "Do I need LangSmith to use this?", a: "No. The Uncoil handler is independent of LangSmith. You can run both side by side if you want." },
      { q: "Can I trace a LangChain agent that calls tools?", a: "Yes. Each tool call is its own span with its input, output and time, under the agent run that called it." },
      { q: "Does streaming still work?", a: "Yes. The handler sees each streamed token, so the time to first token is recorded for streamed model calls." },
      { q: "Which LangChain versions are supported?", a: "Python needs langchain-core 0.2 or newer. The TypeScript handler follows the LangChain callback shape and does not import LangChain, so it keeps working across versions." },
    ],
  },
  {
    slug: "google-gemini",
    name: "Google Gemini",
    title: "Trace Google Gemini API calls",
    description: "Monitor Gemini API calls in Uncoil: model, tokens, latency and errors, with Google's own google-genai library or its OpenAI-compatible endpoint.",
    answer: "To trace Gemini with Uncoil, wrap your google-genai client once with uncoil.wrap_google_genai. If you call Gemini through the OpenAI library, wrap that client with uncoil.wrap_openai instead. uncoil.init() alone does not record google-genai calls.",
    captures: ["Gemini model name", "Prompt and output token counts", "Latency and errors", "Calls grouped into the run that made them"],
    language: "python",
    code: `import uncoil
from google import genai

client = uncoil.wrap_google_genai(genai.Client())  # reads GEMINI_API_KEY

reply = client.models.generate_content(model="${GUIDE_MODELS.gemini}", contents="Hello")
print(reply.text)

uncoil.flush()  # last line of a script, so every step is sent`,
    steps: [
      { title: "Install", body: "Option A uses Google's own library. Option B uses the OpenAI library, because Gemini also speaks the OpenAI chat format.", language: "bash", code: `pip install uncoil-sdk google-genai
pip install uncoil-sdk openai  # only for option B` },
      KEY_STEP,
      { title: "Option A: Google's own google-genai library", body: "Wrap the client once. Then put observe above each tool and trace_agent above the function that answers, so one question becomes one run with every step in it. A function that yields its answer works too. Keep flush() in a finally block: without it, a script that crashes can lose its last steps.", language: "python", code: `import uncoil
from google import genai

client = uncoil.wrap_google_genai(genai.Client())  # reads GEMINI_API_KEY

@uncoil.observe(type="tool")
def order_status(order_id: str) -> str:
    return "shipped"  # your own lookup

@uncoil.trace_agent(name="support-agent")
def ask(question: str) -> str:
    status = order_status("A1")
    reply = client.models.generate_content(
        model="${GUIDE_MODELS.gemini}",
        contents=f"{question} Order A1 is {status}.",
    )
    return reply.text

try:
    print(ask("Where is my order?"))
finally:
    uncoil.flush()` },
      { title: "Option B: the OpenAI-compatible endpoint", body: "Create the OpenAI client with your Gemini key and Google's compatible base URL, then wrap it. Calls to chat.completions are recorded automatically.", language: "python", code: `import os
import uncoil
from openai import OpenAI

gemini = uncoil.wrap_openai(OpenAI(
    api_key=os.environ["GEMINI_API_KEY"],
    base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
))

reply = gemini.chat.completions.create(
    model="${GUIDE_MODELS.gemini}",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      { title: "Chats and the older library", body: "The wrapper does not see client.chats or the older google-generativeai package. Record the call as a step of type llm and copy the model and tokens. Gemini counts thinking tokens apart and bills them as output, so add them. If the chat runs your tools by itself, the usage is that of the last model call only. Call send from the function under trace_agent.", language: "python", code: `import uncoil
from google import genai

client = genai.Client()  # keep it in a variable, the chat needs it
chat = client.chats.create(model="${GUIDE_MODELS.gemini}")

def send(message: str) -> str:
    with uncoil.span("gemini", type="llm", input=message) as step:
        step.set(model="${GUIDE_MODELS.gemini}")  # before the call, so a failed step names it
        reply = chat.send_message(message)
        usage = reply.usage_metadata
        step.set(
            input_tokens=usage.prompt_token_count or 0,
            output_tokens=(usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0),
            cacheReadTokens=usage.cached_content_token_count or 0,
        )
        step.set_output(reply.text)
        return reply.text` },
      verify("Your Gemini call"),
    ],
    notes: [
      { title: "What is recorded", body: "With option A: generate_content and generate_content_stream on client.models and client.aio.models. Calls through client.chats, and through the older google-generativeai package, are not recorded. The chats step above does it for them. If generate_content runs your tools by itself, it shows as one model step with the tokens of the last call only." },
      { title: "init() does not cover google-genai", body: "uncoil.init() records the OpenAI, Anthropic and LangChain libraries. With option B you can call it instead of wrap_openai." },
      { title: "Option B shows the OpenAI label", body: "wrap_openai reads the OpenAI call format, so calls are labeled as OpenAI-style in the trace. The model name you send is always the one shown." },
      { title: "TypeScript", body: "The TypeScript SDK wraps Google's own library with wrapGoogleGenAI. The provider integrations help page shows how." },
      COST_NOTE,
    ],
    doc: "provider-integrations",
    faq: [
      openAiCompatibleFaq("Gemini"),
      { q: "Which Gemini models can I trace?", a: "Any model your key can call. Uncoil records the model name you pass, so new Gemini versions need no update on our side." },
      { q: "Can I trace Gemini inside a bigger agent?", a: "Yes. Wrap the agent entry point with trace_agent and the Gemini calls inside it join that run." },
    ],
  },
  {
    slug: "azure-openai",
    name: "Azure OpenAI",
    title: "Trace Azure OpenAI deployments",
    description: "Log and monitor Azure OpenAI calls in Uncoil: deployment, tokens, latency, content-filter errors and cost, in Python or TypeScript.",
    answer: "To trace Azure OpenAI with Uncoil, wrap the AzureOpenAI client from the OpenAI library. Each request is recorded with the deployment name, tokens, latency and any error, such as a content-filter block.",
    captures: ["Deployment name used for each call", "Token usage and latency", "Content-filter and rate-limit errors", "Calls grouped into the run that made them"],
    language: "python",
    code: `import uncoil
from openai import AzureOpenAI

azure = uncoil.wrap_openai(AzureOpenAI(
    azure_endpoint="https://your-resource.openai.azure.com",
    api_version="2024-10-21",
))

reply = azure.chat.completions.create(
    model="your-deployment-name",
    messages=[{"role": "user", "content": "Hello"}],
)`,
    steps: [
      { title: "Install", body: "Azure OpenAI uses the same library as OpenAI.", language: "bash", code: `pip install uncoil-sdk openai

# for the TypeScript step
npm install "@uncoil.dev/sdk" openai` },
      KEY_STEP,
      { title: "Wrap the Azure client", body: "AZURE_OPENAI_API_KEY is read by the OpenAI library as usual. The model you pass is your deployment name, and that is the name Uncoil records.", language: "python", code: `import uncoil
from openai import AzureOpenAI

azure = uncoil.wrap_openai(AzureOpenAI(
    azure_endpoint="https://your-resource.openai.azure.com",
    api_version="2024-10-21",
))

reply = azure.chat.completions.create(
    model="your-deployment-name",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      { title: "Or in TypeScript", body: "Same idea with the AzureOpenAI class from the openai package.", language: "typescript", code: `import { AzureOpenAI } from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const azure = wrapOpenAI(
  new AzureOpenAI({
    endpoint: "https://your-resource.openai.azure.com",
    apiVersion: "2024-10-21",
  }),
);

const reply = await azure.chat.completions.create({
  model: "your-deployment-name",
  messages: [{ role: "user", content: "Hello" }],
});` },
      verify("Your Azure call"),
    ],
    notes: [
      LABEL_NOTE,
      { title: "Deployment names are not model names", body: "On Azure you call your own deployment name, which can be anything. Uncoil shows that name. Because of that, give the wrapper your rates (see below) if you want a dollar cost per call." },
      COST_NOTE,
    ],
    doc: "provider-integrations",
    faq: [
      openAiCompatibleFaq("Azure OpenAI"),
      { q: "Will I see content-filter blocks?", a: "Yes. A blocked request raises an error in your code, and the same error is recorded on the span, so you can find every blocked call." },
      { q: "Does it work with managed identity instead of a key?", a: "Yes. Authentication is handled by the AzureOpenAI client you create. Uncoil only wraps the calls made through it." },
      { q: "Does the Responses API work too?", a: "Yes. The wrapper records chat.completions and responses calls." },
    ],
  },
  {
    slug: "aws-bedrock",
    name: "AWS Bedrock",
    title: "Trace AWS Bedrock model calls",
    description: "Monitor AWS Bedrock Converse calls in Uncoil with tokens, latency and errors, using a short manual step in Python or TypeScript.",
    answer: "To trace AWS Bedrock with Uncoil, record each Converse call as a step and copy the token counts from the response. Bedrock has no automatic wrapper in the SDK, so this is a few lines you write once.",
    captures: ["Model ID for each Bedrock call", "Input and output tokens from the Converse response", "Latency and throttling errors", "Calls grouped into the agent run"],
    language: "python",
    code: `import boto3
import uncoil

bedrock = boto3.client("bedrock-runtime")

def converse(model_id: str, prompt: str) -> str:
    with uncoil.span("bedrock-converse", type="llm", input=prompt) as step:
        step.set(model=model_id)  # before the call, so a failed step names it
        response = bedrock.converse(
            modelId=model_id,
            messages=[{"role": "user", "content": [{"text": prompt}]}],
        )
        usage = response["usage"]
        # With reasoning on, the first block holds no text.
        text = "".join(block.get("text", "") for block in response["output"]["message"]["content"])
        # Bedrock counts cached tokens apart from inputTokens.
        read = usage.get("cacheReadInputTokens", 0)
        written = usage.get("cacheWriteInputTokens", 0)
        step.set(
            input_tokens=usage["inputTokens"] + read + written,
            output_tokens=usage["outputTokens"],
            cacheReadTokens=read,
            cacheWriteTokens=written,
        )
        step.set_output(text)
        return text`,
    steps: [
      { title: "Install", body: "Nothing extra beyond boto3 and the Uncoil SDK.", language: "bash", code: `pip install uncoil-sdk boto3

# for the TypeScript step
npm install "@uncoil.dev/sdk" @aws-sdk/client-bedrock-runtime` },
      KEY_STEP,
      { title: "Record the Converse call as a step", body: "Open a step around the call, then copy the model and the token counts from the response. If Bedrock throws an error such as throttling, the step records it and the error still reaches your code.", language: "python", code: `import boto3
import uncoil

bedrock = boto3.client("bedrock-runtime")

def converse(model_id: str, prompt: str) -> str:
    with uncoil.span("bedrock-converse", type="llm", input=prompt) as step:
        step.set(model=model_id)  # before the call, so a failed step names it
        response = bedrock.converse(
            modelId=model_id,
            messages=[{"role": "user", "content": [{"text": prompt}]}],
        )
        usage = response["usage"]
        # With reasoning on, the first block holds no text.
        text = "".join(block.get("text", "") for block in response["output"]["message"]["content"])
        # Bedrock counts cached tokens apart from inputTokens.
        read = usage.get("cacheReadInputTokens", 0)
        written = usage.get("cacheWriteInputTokens", 0)
        step.set(
            input_tokens=usage["inputTokens"] + read + written,
            output_tokens=usage["outputTokens"],
            cacheReadTokens=read,
            cacheWriteTokens=written,
        )
        step.set_output(text)
        return text` },
      { title: "Or in TypeScript", body: "The same pattern with the AWS SDK for JavaScript.", language: "typescript", code: `import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { span } from "@uncoil.dev/sdk";

const bedrock = new BedrockRuntimeClient({});

export function converse(modelId: string, prompt: string) {
  return span(
    "bedrock-converse",
    async (step) => {
      step.set({ model: modelId }); // before the call, so a failed step names it
      const response = await bedrock.send(
        new ConverseCommand({
          modelId,
          messages: [{ role: "user", content: [{ text: prompt }] }],
        }),
      );
      // Bedrock counts cached tokens apart from inputTokens.
      const read = response.usage?.cacheReadInputTokens ?? 0;
      const written = response.usage?.cacheWriteInputTokens ?? 0;
      step.set({
        inputTokens: (response.usage?.inputTokens ?? 0) + read + written,
        outputTokens: response.usage?.outputTokens,
        cacheReadTokens: read,
        cacheWriteTokens: written,
      });
      // With reasoning on, the first block holds no text.
      return response.output?.message?.content?.map((block) => block.text ?? "").join("") ?? "";
    },
    { type: "llm", input: prompt },
  );
}` },
      { title: "Group calls into one run", body: "Wrap your agent's entry point with trace_agent (Python) or traceAgent (TypeScript). Every Bedrock step made inside it joins the same trace, in order.", language: "python", code: `@uncoil.trace_agent(name="bedrock-agent")
def run(question: str):
    plan = converse("global.anthropic.claude-sonnet-5-5", question)
    return converse("global.anthropic.claude-sonnet-5-5", plan)` },
      verify("Your Bedrock call"),
    ],
    notes: [
      { title: "Manual, on purpose", body: "The SDK wraps the OpenAI and Anthropic client shapes. Bedrock uses a different API, so there is no one-line wrapper. The step above gives you the same fields with a few lines of your own." },
      { title: "Prices on Bedrock", body: "Claude and OpenAI models get the price AWS lists: ids that start with global. cost the provider's list price, and ids for one region or geography, such as us. or eu., cost 10% more. Other models get the price from the public LiteLLM price list when it has their id. Otherwise, save the price in the project settings." },
      { title: "Anthropic models on Bedrock", body: "If you call Claude through the Anthropic library's Bedrock client, you can wrap that client with wrap_anthropic instead and skip the manual step." },
      COST_NOTE,
    ],
    doc: "python",
    faq: [
      { q: "Can I trace Bedrock streaming calls?", a: "Yes, with the same step. Read the usage block that arrives in the final event of the stream and set the tokens when the stream ends." },
      { q: "Will I see throttling errors?", a: "Yes. An error raised inside the step is recorded on it, with its type and message, and then raised again to your code." },
      { q: "Do I need to change my IAM permissions?", a: "No. Uncoil never talks to AWS. It only receives what your code sends it." },
    ],
  },
  {
    slug: "groq",
    name: "Groq",
    title: "Trace Groq API calls",
    description: "Trace Groq chat completions in Uncoil: model, tokens, latency and errors, with the groq library or the OpenAI client.",
    answer: "To trace Groq with Uncoil, wrap the Groq client with the Uncoil SDK. Its chat.completions calls are recorded with the model, tokens, latency and any error. The OpenAI client pointed at Groq works the same way.",
    captures: ["Groq model name", "Prompt and completion tokens", "Latency, including streamed responses", "Rate-limit errors in order"],
    language: "python",
    code: `import uncoil
from groq import Groq

groq = uncoil.wrap_openai(Groq())

reply = groq.chat.completions.create(
    model="${GUIDE_MODELS.groq}",
    messages=[{"role": "user", "content": "Hello"}],
)`,
    steps: [
      { title: "Install", body: "Use Groq's own library, or the OpenAI one if you prefer.", language: "bash", code: `pip install uncoil-sdk groq

# for the TypeScript step
npm install "@uncoil.dev/sdk" openai` },
      KEY_STEP,
      { title: "Wrap the Groq client", body: "Groq's library has the same chat.completions shape as OpenAI's, so the OpenAI wrapper records it. GROQ_API_KEY is read by Groq's library as usual.", language: "python", code: `import uncoil
from groq import Groq

groq = uncoil.wrap_openai(Groq())

reply = groq.chat.completions.create(
    model="${GUIDE_MODELS.groq}",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      { title: "Or use the OpenAI client", body: "Point the OpenAI library at Groq's compatible endpoint. In TypeScript this is the simplest route.", language: "typescript", code: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const groq = wrapOpenAI(
  new OpenAI({
    apiKey: process.env.GROQ_API_KEY,
    baseURL: "https://api.groq.com/openai/v1",
  }),
);

const reply = await groq.chat.completions.create({
  model: "${GUIDE_MODELS.groq}",
  messages: [{ role: "user", content: "Hello" }],
});` },
      verify("Your Groq call"),
    ],
    notes: [
      { title: "Fast models, many calls", body: "Groq is quick, so agents tend to make many calls. In the run you can see every call in order with its time, which makes slow tool steps stand out." },
      COST_NOTE,
    ],
    doc: "provider-integrations",
    faq: [
      openAiCompatibleFaq("Groq"),
      { q: "Does streaming work?", a: "Yes. With SDK 0.12.0 and older, a streamed call through a wrapped groq client raises a TypeError, so stream with the OpenAI client pointed at Groq (base URL https://api.groq.com/openai/v1). The wrapper records the response and the time to first token." },
      { q: "Will rate-limit errors show up?", a: "Yes. A 429 from Groq is recorded on the call and raised again, so you can see exactly when you were limited." },
    ],
  },
  {
    slug: "nvidia-nim",
    name: "NVIDIA NIM",
    title: "Trace NVIDIA NIM API calls",
    description: "Trace NVIDIA NIM chat completions in Uncoil: model, tokens, latency and errors, using NIM's OpenAI-compatible API.",
    answer: "To trace NVIDIA NIM with Uncoil, point the OpenAI client at the NIM endpoint and wrap it with the Uncoil SDK. Each call is recorded with the model, tokens, latency and any error.",
    captures: ["NIM model name", "Prompt and completion tokens", "Latency, including streamed responses", "Rate-limit and auth errors in order"],
    language: "python",
    code: `import os
import uncoil
from openai import OpenAI

nim = uncoil.wrap_openai(
    OpenAI(
        base_url="https://integrate.api.nvidia.com/v1",
        api_key=os.environ["NVIDIA_API_KEY"],
    )
)

reply = nim.chat.completions.create(
    model="nvidia/nemotron-3.5-lightning-30b-a3b",
    messages=[{"role": "user", "content": "Hello"}],
)`,
    steps: [
      { title: "Install", body: "NIM speaks the OpenAI API, so the OpenAI library is all you need next to the Uncoil SDK.", language: "bash", code: `pip install uncoil-sdk openai

# for the TypeScript step
npm install "@uncoil.dev/sdk" openai` },
      KEY_STEP,
      { title: "Point the client at NIM and wrap it", body: "Set the base URL to the NIM endpoint and pass your NVIDIA API key, which the client sends as a bearer token. For a self-hosted NIM container, use its own /v1 URL instead.", language: "python", code: `import os
import uncoil
from openai import OpenAI

nim = uncoil.wrap_openai(
    OpenAI(
        base_url="https://integrate.api.nvidia.com/v1",
        api_key=os.environ["NVIDIA_API_KEY"],
    )
)

reply = nim.chat.completions.create(
    model="nvidia/nemotron-3.5-lightning-30b-a3b",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      { title: "Or use TypeScript", body: "The same setup works with the OpenAI client for Node.", language: "typescript", code: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const nim = wrapOpenAI(
  new OpenAI({
    apiKey: process.env.NVIDIA_API_KEY,
    baseURL: "https://integrate.api.nvidia.com/v1",
  }),
);

const reply = await nim.chat.completions.create({
  model: "nvidia/nemotron-3.5-lightning-30b-a3b",
  messages: [{ role: "user", content: "Hello" }],
});` },
      verify("Your NIM call"),
    ],
    notes: [
      LABEL_NOTE,
      { title: "About cost", body: "The public price lists have no price for nvidia/nemotron-3.5-lightning-30b-a3b, so its calls show tokens and no cost. To see dollars, save your own price in the project settings, or give the wrapper your rates with calculate_cost (Python) or calculateCost (TypeScript)." },
    ],
    doc: "provider-integrations",
    faq: [
      openAiCompatibleFaq("NVIDIA NIM"),
      { q: "Does this work with a self-hosted NIM?", a: "Yes. Set the base URL to your container's /v1 address. The wrapper only reads the OpenAI-style call, so it does not matter where the model runs." },
    ],
  },
  {
    slug: "ollama",
    name: "Ollama",
    title: "Trace local Ollama models",
    description: "Add observability to local Ollama models: trace each call with model, tokens and latency in Uncoil, using Ollama's OpenAI-compatible API.",
    answer: "To trace Ollama with Uncoil, use the OpenAI client pointed at Ollama's local /v1 endpoint and wrap it with the Uncoil SDK. Each local call is recorded with the model, tokens and latency.",
    captures: ["Local model name and tag", "Token counts reported by Ollama", "Latency per call, including slow cold starts", "Calls grouped into the agent run"],
    language: "python",
    code: `import uncoil
from openai import OpenAI

ollama = uncoil.wrap_openai(OpenAI(
    base_url="http://localhost:11434/v1",
    api_key="ollama",
))

reply = ollama.chat.completions.create(
    model="mimo-v2.6",
    messages=[{"role": "user", "content": "Hello"}],
)`,
    steps: [
      { title: "Make sure Ollama is running", body: "Start Ollama and pull a model once. The compatible API listens on port 11434.", language: "bash", code: `ollama pull mimo-v2.6` },
      { title: "Install", body: "The OpenAI library talks to Ollama, so no Ollama-specific package is needed.", language: "bash", code: `pip install uncoil-sdk openai

# for the TypeScript step
npm install "@uncoil.dev/sdk" openai` },
      KEY_STEP,
      { title: "Wrap the client", body: "Ollama ignores the API key but the library wants one, so any text works.", language: "python", code: `import uncoil
from openai import OpenAI

ollama = uncoil.wrap_openai(OpenAI(
    base_url="http://localhost:11434/v1",
    api_key="ollama",
))

reply = ollama.chat.completions.create(
    model="mimo-v2.6",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      { title: "Or in TypeScript", body: "Same endpoint, same wrapper.", language: "typescript", code: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const ollama = wrapOpenAI(
  new OpenAI({ baseURL: "http://localhost:11434/v1", apiKey: "ollama" }),
);

const reply = await ollama.chat.completions.create({
  model: "mimo-v2.6",
  messages: [{ role: "user", content: "Hello" }],
});` },
      verify("Your local call"),
    ],
    notes: [
      { title: "Labels in the trace", body: "The TypeScript wrapper labels these calls ollama. The Python wrapper labels them as OpenAI. The model name you send is always the one shown." },
      { title: "Your prompts leave your machine", body: "The model runs locally, but Uncoil is a hosted service, so the prompts and answers you record are sent to it. To keep content out, turn off input and output capture on the wrapper, or use the redaction options in the SDK." },
      { title: "Local models cost nothing per call", body: "Local models are not on Uncoil's list of public prices, so they show tokens and no dollar cost. If a local model uses a vendor's model name, save it with a price of 0 in the project settings, or put in an estimate of your hardware cost per token." },
    ],
    doc: "provider-integrations",
    faq: [
      openAiCompatibleFaq("Ollama"),
      { q: "Can I use Ollama's own Python library instead?", a: "Not through the wrapper. The wrapper covers OpenAI-style clients. With Ollama's own library, record the call as a step and copy the token counts from the response." },
      { q: "Why is my first call so slow?", a: "Ollama loads the model into memory on the first call. In the trace you will see that first call take much longer than the rest." },
    ],
  },
  {
    slug: "litellm",
    name: "LiteLLM",
    title: "Trace every provider behind your LiteLLM proxy",
    description: "Trace LiteLLM in Uncoil: turn on the proxy's OpenTelemetry callback to record every provider it routes to, with no app changes, or wrap your client to see calls inside each agent run.",
    answer: "To trace every provider behind a LiteLLM proxy, add the otel callback to the proxy config and point it at Uncoil's OpenTelemetry endpoint with your project key. Each request, whichever provider answered, arrives with its model, tokens, LiteLLM's own cost, the prompt and the reply. No app code changes.",
    captures: ["The model and provider that answered", "Input and output tokens", "LiteLLM's own cost for the call", "The prompt and the reply"],
    language: "bash",
    code: `# litellm config.yaml
litellm_settings:
  callbacks: ["otel"]

# environment of the proxy
OTEL_EXPORTER="otlp_http"
OTEL_ENDPOINT="https://eu.cloud.uncoil.dev/api/otel"
OTEL_HEADERS="Authorization=Bearer uncoil_sk_live_..."`,
    steps: [
      KEY_STEP,
      { title: "Option A: the whole proxy, no app changes", body: "Add the otel callback to the proxy config and give it Uncoil's endpoint and your key. LiteLLM adds /v1/traces to the address itself, and Uncoil accepts that path and LiteLLM's protobuf format. Restart the proxy. Every request it handles is now traced, for every provider and every app that calls it.", language: "bash", code: `# config.yaml
litellm_settings:
  callbacks: ["otel"]

# environment of the proxy
OTEL_EXPORTER="otlp_http"
OTEL_ENDPOINT="https://eu.cloud.uncoil.dev/api/otel"
OTEL_HEADERS="Authorization=Bearer uncoil_sk_live_..."` },
      { title: "Option B: inside your agent runs", body: "The proxy only sees single requests. To see each call inside the agent run that made it, next to your tool calls, point an OpenAI client at the proxy and wrap it in your app instead.", language: "python", code: `import uncoil
from openai import OpenAI

llm = uncoil.wrap_openai(OpenAI(
    base_url="http://localhost:4000",
    api_key="your-litellm-key",
))

reply = llm.chat.completions.create(
    model="${GUIDE_MODELS.openai}",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      { title: "Option C: litellm.completion in your code", body: "If you call the LiteLLM library directly, the same callback works there. Install the OpenTelemetry exporter (pip install litellm opentelemetry-exporter-otlp), set the same three environment variables and turn the callback on in code.", language: "python", code: `import litellm

litellm.callbacks = ["otel"]

reply = litellm.completion(
    model="anthropic/${GUIDE_MODELS.claude}",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      verify("A request through LiteLLM"),
    ],
    notes: [
      { title: "Pick one route per service", body: "Option A traces at the proxy and Option B in your app. Running both for the same calls records each call twice. Use the proxy route for apps you cannot change, and the wrapper where you want calls grouped into agent runs." },
      { title: "What each proxy request becomes", body: "With Option A each request is its own short run, named litellm_request, with the model, provider, tokens, cost, prompt and reply on it. LiteLLM also sends a raw response span with no content, which Uncoil skips, and traces the health checks of your load balancer or Kubernetes, which Uncoil leaves out." },
      { title: "TypeScript", body: "For option B in TypeScript, wrap the OpenAI client with wrapOpenAI. The provider integrations help page shows how." },
      { title: "About cost", body: "LiteLLM sends its own price for each call, and Uncoil uses it. Calls without one are priced from public list prices, or from your own prices in the project settings." },
    ],
    doc: "provider-integrations",
    faq: [
      { q: "Can Uncoil trace requests across every provider we proxy through LiteLLM?", a: "Yes. The otel callback runs inside the proxy, so every request is traced whichever provider answers: OpenAI, Anthropic, Bedrock, Vertex, Azure or a local model. You change the proxy config once instead of every app." },
      { q: "Does the callback slow down the proxy?", a: "LiteLLM sends spans in the background after the response, in batches. Uncoil is never in the request path, so if it is slow or down your calls still go through." },
      { q: "LiteLLM already logs spend. Why add Uncoil?", a: "LiteLLM's logs answer what each key spent. Uncoil adds the prompt and reply, failure groups, alerts and, with the wrapper, the agent run around each call." },
      { q: "Does it work with the proxy in a team setup?", a: "Yes. One proxy can send everything to one Uncoil project. If teams need separate projects, give each team's apps the wrapper with their own project key." },
    ],
  },
  {
    slug: "openrouter",
    name: "OpenRouter",
    title: "Trace OpenRouter calls",
    description: "Monitor OpenRouter requests in Uncoil: which model answered, tokens, latency and errors, with the OpenAI client in Python or TypeScript.",
    answer: "To trace OpenRouter with Uncoil, point the OpenAI client at OpenRouter's base URL and wrap it with the Uncoil SDK. Each request is recorded with the model you chose, tokens, latency and any error.",
    captures: ["The model slug you requested", "Token usage and latency", "Provider errors and rate limits", "Calls grouped into the agent run"],
    language: "typescript",
    code: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const openrouter = wrapOpenAI(
  new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: "https://openrouter.ai/api/v1",
  }),
);

const reply = await openrouter.chat.completions.create({
  model: "anthropic/claude-sonnet-5.6",
  messages: [{ role: "user", content: "Hello" }],
});`,
    steps: [
      { title: "Install", body: "OpenRouter uses the OpenAI library.", language: "bash", code: `npm install "@uncoil.dev/sdk" openai` },
      KEY_STEP,
      { title: "Wrap the client", body: "Set OpenRouter's base URL and your OpenRouter key, then wrap the client.", language: "typescript", code: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const openrouter = wrapOpenAI(
  new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: "https://openrouter.ai/api/v1",
  }),
);

const reply = await openrouter.chat.completions.create({
  model: "anthropic/claude-sonnet-5.6",
  messages: [{ role: "user", content: "Hello" }],
});` },
      { title: "Or in Python", body: "The same two lines in Python.", language: "python", code: `import os
import uncoil
from openai import OpenAI

openrouter = uncoil.wrap_openai(OpenAI(
    api_key=os.environ["OPENROUTER_API_KEY"],
    base_url="https://openrouter.ai/api/v1",
))

reply = openrouter.chat.completions.create(
    model="anthropic/claude-sonnet-5.6",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      verify("Your OpenRouter call"),
    ],
    notes: [
      { title: "Compare models in one place", body: "Because the model slug is recorded on every call, you can run the same agent on two models and compare their runs side by side in Uncoil." },
      COST_NOTE,
    ],
    doc: "provider-integrations",
    faq: [
      openAiCompatibleFaq("OpenRouter"),
      { q: "Does it record which provider OpenRouter used behind the scenes?", a: "Uncoil records what the response returns. The model name is always saved. Extra routing details are saved only when OpenRouter includes them in the response." },
      { q: "Do model names with a slash work?", a: "Yes. Slugs like anthropic/claude-sonnet-5.6 are stored exactly as you send them." },
    ],
  },
  {
    slug: "deepseek",
    name: "DeepSeek",
    title: "Trace DeepSeek API calls",
    description: "Trace DeepSeek requests in Uncoil: model, tokens, latency and errors, with the OpenAI client pointed at DeepSeek in Python or TypeScript.",
    answer: "To trace DeepSeek with Uncoil, point the OpenAI client at DeepSeek's base URL and wrap it with the Uncoil SDK. Each request is recorded with the model, tokens, latency and any error.",
    captures: ["The model name you requested", "Token usage and latency", "Provider errors and rate limits", "Calls grouped into the agent run"],
    language: "typescript",
    code: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const deepseek = wrapOpenAI(
  new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY,
    baseURL: "https://api.deepseek.com",
  }),
);

const reply = await deepseek.chat.completions.create({
  model: "${GUIDE_MODELS.deepseek}",
  messages: [{ role: "user", content: "Hello" }],
});`,
    steps: [
      { title: "Install", body: "DeepSeek's API is OpenAI-compatible, so it uses the OpenAI library.", language: "bash", code: `npm install "@uncoil.dev/sdk" openai` },
      KEY_STEP,
      { title: "Wrap the client", body: "Set DeepSeek's base URL and your DeepSeek key, then wrap the client.", language: "typescript", code: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const deepseek = wrapOpenAI(
  new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY,
    baseURL: "https://api.deepseek.com",
  }),
);

const reply = await deepseek.chat.completions.create({
  model: "${GUIDE_MODELS.deepseek}",
  messages: [{ role: "user", content: "Hello" }],
});` },
      { title: "Or in Python", body: "The same wrap in Python.", language: "python", code: `import os
import uncoil
from openai import OpenAI

deepseek = uncoil.wrap_openai(OpenAI(
    api_key=os.environ["DEEPSEEK_API_KEY"],
    base_url="https://api.deepseek.com",
))

reply = deepseek.chat.completions.create(
    model="${GUIDE_MODELS.deepseek}",
    messages=[{"role": "user", "content": "Hello"}],
)` },
      verify("Your DeepSeek call"),
    ],
    notes: [
      { title: "Labels in the trace", body: "The TypeScript wrapper labels these calls deepseek. The Python wrapper labels them as OpenAI. The model name you send is always the one shown." },
      COST_NOTE,
    ],
    doc: "provider-integrations",
    faq: [
      openAiCompatibleFaq("DeepSeek"),
      { q: "Which model names can I use?", a: "Any model name DeepSeek accepts. Uncoil stores the name exactly as you send it, so check DeepSeek's API docs for the current list." },
      { q: "Do I need a separate SDK for DeepSeek?", a: "No. The Uncoil wrapper works on the OpenAI client, which DeepSeek's API is compatible with." },
    ],
  },
  {
    slug: "mistral",
    name: "Mistral",
    title: "Trace Mistral API calls",
    description: "Trace Mistral chat calls in Uncoil with tokens, latency and errors, using a short step around the mistralai library.",
    answer: "To trace Mistral with Uncoil, record each chat call as a step and copy the token counts from the response. The mistralai library is not wrapped automatically, so this is a few lines you add once.",
    captures: ["Mistral model name", "Prompt and completion tokens", "Latency and API errors", "Calls grouped into the agent run"],
    language: "python",
    code: `import os
import uncoil
from mistralai.client import Mistral

mistral = Mistral(api_key=os.environ["MISTRAL_API_KEY"])

def ask(prompt: str) -> str:
    messages = [{"role": "user", "content": prompt}]
    with uncoil.span("mistral-chat", type="llm", input=messages) as step:
        step.set(model="mistral-large-latest")  # before the call, so a failed step names it
        response = mistral.chat.complete(model="mistral-large-latest", messages=messages)
        text = response.choices[0].message.content
        step.set(
            input_tokens=response.usage.prompt_tokens,
            output_tokens=response.usage.completion_tokens,
            usage=response.usage.model_dump(),  # holds the cached tokens, which cost less
        )
        step.set_output(text)
        return text`,
    steps: [
      { title: "Install", body: "Mistral's official library plus the Uncoil SDK.", language: "bash", code: `pip install uncoil-sdk mistralai` },
      KEY_STEP,
      { title: "Record the call as a step", body: "Mistral's chat.complete is not the same shape as OpenAI's, so there is no one-line wrapper. Open a step around the call, then copy the model and tokens from the response. Errors are recorded and still reach your code.", language: "python", code: `import os
import uncoil
from mistralai.client import Mistral

mistral = Mistral(api_key=os.environ["MISTRAL_API_KEY"])

def ask(prompt: str) -> str:
    messages = [{"role": "user", "content": prompt}]
    with uncoil.span("mistral-chat", type="llm", input=messages) as step:
        step.set(model="mistral-large-latest")  # before the call, so a failed step names it
        response = mistral.chat.complete(model="mistral-large-latest", messages=messages)
        text = response.choices[0].message.content
        step.set(
            input_tokens=response.usage.prompt_tokens,
            output_tokens=response.usage.completion_tokens,
            usage=response.usage.model_dump(),  # holds the cached tokens, which cost less
        )
        step.set_output(text)
        return text` },
      { title: "Put it inside an agent run", body: "Wrap the function that drives your agent with trace_agent. All Mistral steps inside it join one trace.", language: "python", code: `@uncoil.trace_agent(name="mistral-agent")
def run(question: str) -> str:
    draft = ask(question)
    return ask("Improve this answer: " + draft)` },
      verify("Your Mistral call"),
    ],
    notes: [
      { title: "Manual, on purpose", body: "The SDK wraps the OpenAI and Anthropic client shapes. Mistral's library has its own, so you record the call yourself. It is the same data, a few lines longer." },
      COST_NOTE,
    ],
    doc: "python",
    faq: [
      { q: "Can I trace streaming with Mistral?", a: "Yes. Keep the step open while you read the stream, then set the tokens from the final chunk before the step ends." },
      { q: "Does it work with Mistral through Azure or Bedrock?", a: "Yes. Record the call as a step the same way. Only the client you call changes." },
      { q: "Is the TypeScript library supported?", a: "Yes, with the span function: open it around the call, set the model and tokens from the response, and return the text." },
    ],
  },
  {
    slug: "dspy",
    name: "DSPy",
    title: "Trace DSPy programs",
    description: "Trace DSPy modules and optimizer runs in Uncoil: one trace per program call, with the model calls, tokens and cost inside it.",
    answer: "To trace DSPy with Uncoil, add a small DSPy callback that records each model and tool call, and wrap the function that calls your program with trace_agent. Open a step around each module you want to see.",
    captures: ["One trace per program call", "Each model call with its prompt, tokens and cost", "A step for each module you mark", "Inputs and outputs of each module", "Errors and slow modules in order"],
    language: "python",
    code: `import dspy
import uncoil
from dspy.utils.callback import BaseCallback

class UncoilCallback(BaseCallback):
    def __init__(self):
        self.calls = {}

    def on_lm_start(self, call_id, instance, inputs):
        call = uncoil.span(instance.model, type="llm", input=inputs.get("prompt"))
        step = call.__enter__()
        step.set(model=instance.model)
        self.calls[call_id] = (instance, call, step)

    def on_lm_end(self, call_id, outputs, exception=None):
        lm, call, step = self.calls.pop(call_id)
        if exception:
            call.__exit__(type(exception), exception, exception.__traceback__)
            return
        for entry in reversed(lm.history):
            if entry["response"] is outputs or entry["outputs"] is outputs:
                usage = entry["usage"]  # empty when DSPy answered from its cache
                step.input = entry["messages"] or entry["prompt"]
                step.set_output(entry["outputs"][0])
                step.set(
                    model=entry["response_model"],
                    input_tokens=usage.get("prompt_tokens", 0),
                    output_tokens=usage.get("completion_tokens", 0),
                    usage=usage,
                )
                break
        call.__exit__(None, None, None)

    def on_tool_start(self, call_id, instance, inputs):
        call = uncoil.span(instance.name, type="tool", input=inputs.get("kwargs", inputs))
        self.calls[call_id] = (call, call.__enter__())

    def on_tool_end(self, call_id, outputs, exception=None):
        call, step = self.calls.pop(call_id)
        if exception:
            call.__exit__(type(exception), exception, exception.__traceback__)
            return
        step.set_output(outputs)
        call.__exit__(None, None, None)

dspy.configure(lm=dspy.LM("openai/${GUIDE_MODELS.openai}"), callbacks=[UncoilCallback()])

program = dspy.ChainOfThought("question -> answer")

@uncoil.trace_agent(name="dspy-qa")
def answer(question: str) -> str:
    return program(question=question).answer`,
    steps: [
      { title: "Install", body: "DSPy and the Uncoil SDK.", language: "bash", code: `pip install uncoil-sdk "dspy>=3.5"` },
      KEY_STEP,
      { title: "Record the model and tool calls", body: "DSPy tells a callback when each model and tool call starts and ends. This one records a model call as a step with its prompt, answer, model and tokens, and a tool call with its input, output and error. Paste it once, and put your own model name in dspy.LM.", language: "python", code: `import dspy
import uncoil
from dspy.utils.callback import BaseCallback

class UncoilCallback(BaseCallback):
    def __init__(self):
        self.calls = {}

    def on_lm_start(self, call_id, instance, inputs):
        call = uncoil.span(instance.model, type="llm", input=inputs.get("prompt"))
        step = call.__enter__()
        step.set(model=instance.model)
        self.calls[call_id] = (instance, call, step)

    def on_lm_end(self, call_id, outputs, exception=None):
        lm, call, step = self.calls.pop(call_id)
        if exception:
            call.__exit__(type(exception), exception, exception.__traceback__)
            return
        for entry in reversed(lm.history):
            if entry["response"] is outputs or entry["outputs"] is outputs:
                usage = entry["usage"]  # empty when DSPy answered from its cache
                step.input = entry["messages"] or entry["prompt"]
                step.set_output(entry["outputs"][0])
                step.set(
                    model=entry["response_model"],
                    input_tokens=usage.get("prompt_tokens", 0),
                    output_tokens=usage.get("completion_tokens", 0),
                    usage=usage,
                )
                break
        call.__exit__(None, None, None)

    def on_tool_start(self, call_id, instance, inputs):
        call = uncoil.span(instance.name, type="tool", input=inputs.get("kwargs", inputs))
        self.calls[call_id] = (call, call.__enter__())

    def on_tool_end(self, call_id, outputs, exception=None):
        call, step = self.calls.pop(call_id)
        if exception:
            call.__exit__(type(exception), exception, exception.__traceback__)
            return
        step.set_output(outputs)
        call.__exit__(None, None, None)

dspy.configure(lm=dspy.LM("openai/${GUIDE_MODELS.openai}"), callbacks=[UncoilCallback()])` },
      { title: "Wrap the program call", body: "trace_agent turns each call into one run. The model calls made inside it join that run.", language: "python", code: `program = dspy.ChainOfThought("question -> answer")

@uncoil.trace_agent(name="dspy-qa")
def answer(question: str) -> str:
    return program(question=question).answer` },
      { title: "Mark the modules you care about", body: "For a program with several modules, open a step in each one's forward method. The run then shows which module was slow or wrong.", language: "python", code: `class RAG(dspy.Module):
    def __init__(self):
        self.retrieve = dspy.Retrieve(k=3)
        self.generate = dspy.ChainOfThought("context, question -> answer")

    def forward(self, question):
        with uncoil.span("retrieve", type="retrieval", input=question) as step:
            context = self.retrieve(question).passages
            step.set_output(context)
        with uncoil.span("generate", type="agent", input=question) as step:
            result = self.generate(context=context, question=question)
            step.set_output(result.answer)
            return result` },
      verify("Your DSPy program"),
    ],
    notes: [
      { title: "Why a callback", body: "DSPy has its own model client, so uncoil.init() does not see its calls. The callback above was run with DSPy 3.5." },
      { title: "Cached answers", body: "DSPy keeps answers and reuses them for the same question. Those calls show in the run with 0 tokens, because nothing was sent to the provider." },
      { title: "Tracing during optimization", body: "Optimizers can run your program hundreds of times. Use the sample rate option on the client so you only keep a share of those runs. End an optimizer script with uncoil.flush(timeout=None), which waits until every step is sent." },
    ],
    doc: "python",
    faq: [
      { q: "Will I see the prompts DSPy builds?", a: "Yes. The callback records the messages DSPy sent to the model, so you can open a model call and read the final prompt." },
      { q: "Can I trace an optimizer or evaluation run?", a: "Yes. Wrap the function that calls compile or evaluate with trace_agent, and pass num_threads=1 to dspy.Evaluate and to optimizers that take it. With more threads, the model calls are still recorded but each one lands in a run of its own." },
      { q: "Does it work with async DSPy programs?", a: "Yes. trace_agent and span work in async functions and keep concurrent runs in separate traces." },
    ],
  },
  {
    slug: "haystack",
    name: "Haystack",
    title: "Trace Haystack pipelines",
    description: "Trace Haystack pipelines in Uncoil: one run per pipeline call, with steps for retrieval, prompts and generation.",
    answer: "To trace Haystack with Uncoil, call uncoil.init() once and wrap the function that calls pipeline.run with trace_agent. OpenAI and Anthropic calls are recorded with tokens and cost, and you open a step for any other part you want to inspect.",
    captures: ["One trace per pipeline run", "Retrieval as its own step", "OpenAI and Anthropic calls with tokens and cost", "Errors that stop a pipeline"],
    language: "python",
    code: `import uncoil

uncoil.init()  # records the OpenAI and Anthropic calls Haystack makes

@uncoil.trace_agent(name="haystack-rag")
def answer(question: str) -> str:
    with uncoil.span("pipeline", type="agent", input=question) as step:
        result = pipeline.run({
            "retriever": {"query": question},
            "prompt_builder": {"question": question},
        })
        reply = result["llm"]["replies"][0].text
        step.set_output(reply)
        return reply`,
    steps: [
      { title: "Install", body: "Haystack and the Uncoil SDK.", language: "bash", code: `pip install uncoil-sdk haystack-ai` },
      KEY_STEP,
      { title: "Wrap the pipeline call", body: "Call init() once at startup, so the model calls Haystack makes through the OpenAI and Anthropic libraries are recorded. trace_agent turns one function call into one run, and the step shows the whole pipeline as a timed block with its input and the reply. Use a chat generator such as OpenAIChatGenerator, named llm in your pipeline.", language: "python", code: `import uncoil

uncoil.init()  # records the OpenAI and Anthropic calls Haystack makes

@uncoil.trace_agent(name="haystack-rag")
def answer(question: str) -> str:
    with uncoil.span("pipeline", type="agent", input=question) as step:
        result = pipeline.run({
            "retriever": {"query": question},
            "prompt_builder": {"question": question},
        })
        reply = result["llm"]["replies"][0].text
        step.set_output(reply)
        return reply` },
      { title: "Split out retrieval", body: "To see retrieval separately from generation, run the retriever on its own inside its own step. The model call is recorded by init(), so it needs no step of its own.", language: "python", code: `from haystack.dataclasses import ChatMessage

@uncoil.trace_agent(name="haystack-split")
def answer(question: str) -> str:
    with uncoil.span("retrieve", type="retrieval", input=question) as step:
        docs = retriever.run(query=question)["documents"]
        step.set_output([d.content[:200] for d in docs])
    out = generator.run(messages=[ChatMessage.from_user(build_prompt(question, docs))])
    return out["replies"][0].text` },
      verify("Your pipeline"),
    ],
    notes: [
      { title: "Per-component spans are not automatic", body: "init() records the model calls that go through the OpenAI and Anthropic libraries. Other components, such as retrievers and rankers, show up when you open a step around them." },
    ],
    doc: "python",
    faq: [
      { q: "Can I see which documents the retriever returned?", a: "Yes. Set the step's output to the documents, or a short preview of each, and open it in the trace." },
      { q: "Does it work with Haystack agents that use tools?", a: "Yes. Wrap the agent call with trace_agent and open a step in each tool function so every tool call appears in order." },
      { q: "Is the model call itself recorded?", a: "Yes for generators that use the OpenAI or Anthropic library, such as OpenAIChatGenerator: uncoil.init() records them with tokens. For other generators, open a step and set the tokens from the reply metadata." },
    ],
  },
  {
    slug: "semantic-kernel",
    name: "Semantic Kernel",
    title: "Trace Semantic Kernel agents",
    description: "Trace Semantic Kernel functions and agents in Python with Uncoil: one run per invocation, with steps for each function.",
    answer: "To trace Semantic Kernel with Uncoil in Python, call uncoil.init() once, wrap the invocation with trace_agent and open a step around the kernel function or agent call. OpenAI and Anthropic calls are recorded with tokens and cost. Plugins you mark show up as steps in order.",
    captures: ["One trace per kernel invocation", "OpenAI and Anthropic calls with tokens and cost", "A step for each function or plugin you mark", "Inputs, outputs and timing", "Errors in order"],
    language: "python",
    code: `import uncoil

uncoil.init()  # records the OpenAI and Anthropic calls Semantic Kernel makes

@uncoil.trace_agent(name="sk-assistant")
async def ask(question: str) -> str:
    with uncoil.span("kernel-invoke", type="agent", input=question) as step:
        result = await kernel.invoke(plugin_name="chat", function_name="answer", question=question)
        step.set_output(str(result))
        return str(result)`,
    steps: [
      { title: "Install", body: "The Python flavor of Semantic Kernel and the Uncoil SDK.", language: "bash", code: `pip install uncoil-sdk semantic-kernel` },
      KEY_STEP,
      { title: "Wrap the invocation", body: "Call init() once at startup, so the model calls Semantic Kernel makes are recorded. trace_agent and span both work in async functions.", language: "python", code: `import uncoil

uncoil.init()  # records the OpenAI and Anthropic calls Semantic Kernel makes

@uncoil.trace_agent(name="sk-assistant")
async def ask(question: str) -> str:
    with uncoil.span("kernel-invoke", type="agent", input=question) as step:
        result = await kernel.invoke(plugin_name="chat", function_name="answer", question=question)
        step.set_output(str(result))
        return str(result)` },
      { title: "Show plugin calls", body: "A kernel function decorator is the best place for a step, because every call through it is then recorded wherever it comes from.", language: "python", code: `from semantic_kernel.functions import kernel_function

class OrdersPlugin:
    @kernel_function(description="Look up an order by id")
    async def lookup(self, order_id: str) -> str:
        with uncoil.span("orders.lookup", type="tool", input=order_id) as step:
            status = await orders_api.status(order_id)
            step.set_output(status)
            return status` },
      verify("Your kernel call"),
    ],
    notes: [
      { title: "Python only for now", body: "The Uncoil SDKs are available for Python and TypeScript. For Semantic Kernel in .NET or Java, you can send traces to the Uncoil API directly." },
      { title: "Model calls", body: "Semantic Kernel's OpenAI, Azure OpenAI and Anthropic connectors use the official libraries, so uncoil.init() records their calls. With another connector, open a step around the call and set the model and tokens yourself." },
      { title: "Multi-agent runtimes", body: "If you use InProcessRuntime, start it inside the traced function. A runtime started earlier does not see the run, so its model and plugin calls land in runs of their own." },
      { title: "Streamed answers", body: "In Python SDK versions before 0.9.0, streamed OpenAI answers in Semantic Kernel fail once init() is on. On those versions call kernel.invoke, not kernel.invoke_stream." },
    ],
    doc: "python",
    faq: [
      { q: "Does Uncoil read Semantic Kernel's OpenTelemetry output?", a: "Uncoil accepts OTLP over HTTP, as protobuf or JSON. gRPC is not accepted, so set your exporter to HTTP." },
      { q: "Can I trace planners and multi-step agents?", a: "Yes. Wrap the planner or agent call, and add a step to each plugin function it can call." },
      { q: "Does it work with async kernels?", a: "Yes. Concurrent invocations are kept in separate traces." },
    ],
  },
  {
    slug: "smolagents",
    name: "smolagents",
    title: "Trace Hugging Face smolagents",
    description: "Trace smolagents CodeAgent and ToolCallingAgent runs in Uncoil: one trace per task, with model calls and tools as steps.",
    answer: "To trace smolagents with Uncoil, pass uncoil.smolagents_callback() to your agent and wrap the call to agent.run with trace_agent. You get one trace per task, with each model call, its tokens and what the agent did next, in order.",
    captures: ["One trace per agent.run task", "Each model call with its prompt, answer and tokens", "The code a CodeAgent runs, or each tool call of a ToolCallingAgent", "Failures and retries", "Total time for the task"],
    language: "python",
    code: `import uncoil
from smolagents import CodeAgent, InferenceClientModel, tool

@tool
def get_weather(city: str) -> str:
    """Return the weather for a city.

    Args:
        city: Name of the city.
    """
    return f"Sunny in {city}"

agent = CodeAgent(
    tools=[get_weather],
    model=InferenceClientModel(),
    step_callbacks=uncoil.smolagents_callback().step_callbacks,
)

@uncoil.trace_agent(name="smolagent")
def run(task: str):
    return agent.run(task)`,
    steps: [
      { title: "Install", body: "The Uncoil SDK with smolagents. Add the smolagents extra your model class needs, such as smolagents[openai].", language: "bash", code: `pip install "uncoil-sdk[smolagents]"` },
      KEY_STEP,
      { title: "Add the callback to your agent", body: "smolagents calls it after each step the agent takes. It records the model call with its tokens, whichever model class you use, and the code or tool call that came out of it. Keep your own tools in the list.", language: "python", code: `import uncoil
from smolagents import CodeAgent, InferenceClientModel

agent = CodeAgent(
    tools=[],
    model=InferenceClientModel(),
    step_callbacks=uncoil.smolagents_callback().step_callbacks,
)` },
      { title: "Wrap agent.run", body: "Each task becomes one run. Everything recorded inside while the agent works joins it.", language: "python", code: `@uncoil.trace_agent(name="smolagent")
def run(task: str):
    return agent.run(task)` },
      verify("Your agent task"),
    ],
    notes: [
      { title: "Code agents write code", body: "A CodeAgent calls your tools from the Python it writes. Each piece of code is one step named python_interpreter, with the code, what it printed and any error from a tool. Leave uncoil.span out of the tools: smolagents runs that code in another thread, so those steps would land in runs of their own." },
      { title: "Cost", body: "Uncoil has no list price for most open models, so they show tokens and $0. Save your own price in the project settings to see dollars." },
      { title: "Text left out of failed steps", body: "With a ToolCallingAgent, a tool that raised has no input, and the model step that asked for it has no reply. When an error stops the agent, such as a model that does not answer, the agent and model steps show only its type, and the run shows the message. Set UNCOIL_CAPTURE_ALL_TEXT=true to send this text too." },
      { title: "Do not add uncoil.init() here", body: "The callback already records the model calls. With init() as well, models that use the OpenAI or Anthropic library are recorded twice." },
    ],
    doc: "python",
    faq: [
      { q: "Does it work with ToolCallingAgent too?", a: "Yes. Pass the same callback and wrap agent.run. Each tool call that works is its own step, with its input and output. When a tool fails, the run shows the error on that step or on the model step that asked for it. If the agent calls several tools in one step, each of them shows the output of the whole step." },
      { q: "Can I see why an agent looped?", a: "Yes. Repeated tool calls appear one after another in the run, so a loop is easy to spot." },
      { q: "Does it work with multi-agent setups?", a: "Yes. Give each managed agent its own step_callbacks. Under a ToolCallingAgent their steps join the same run. Under a CodeAgent each managed agent becomes a separate run, because smolagents calls it from another thread." },
    ],
  },
  {
    slug: "agno",
    name: "Agno",
    title: "Trace Agno agents",
    description: "Trace Agno agents in Uncoil: every OpenAI model call, tool call, token count and failure in one run. Python setup with copy-paste code.",
    answer: "To trace an Agno agent with Uncoil, call uncoil.init() once at startup and wrap agent.run in trace_agent. Every model call Agno makes through the OpenAI library joins one run, and trace_tools adds your tools as steps.",
    captures: ["One run per agent.run call", "OpenAI model calls with tokens and time", "Tool calls with input and output", "Errors in the order they happened"],
    language: "python",
    code: `import uncoil
from agno.agent import Agent
from agno.models.openai import OpenAIChat

uncoil.init()  # once, at startup

agent = Agent(model=OpenAIChat(id="${GUIDE_MODELS.openai}", reasoning_effort="none"))

@uncoil.trace_agent(name="agno-support")
def ask(question: str) -> str:
    result = agent.run(question)
    if result.status == "ERROR":  # Agno returns a model error instead of raising it
        raise RuntimeError(result.content)
    return result.content`,
    steps: [
      { title: "Install", body: "The Uncoil SDK sits next to Agno and the OpenAI library that Agno's OpenAI models use.", language: "bash", code: `pip install uncoil-sdk agno openai`, time: "1 min" },
      KEY_STEP,
      { title: "Switch tracing on", body: "Call init() once at startup. Agno's OpenAIChat model calls OpenAI through the official library, so every model call it makes is recorded with tokens, time and errors.", language: "python", code: `import uncoil

uncoil.init()`, time: "1 min" },
      { title: "Wrap the run and your tools", body: "trace_agent turns one agent.run call into one run. Wrap each tool function with trace_tools before you hand it to the agent; the docstring and type hints are kept, so Agno builds the same tool description. For a function that already has Agno's @tool decorator, put @uncoil.observe(type=\"tool\") on the line under @tool instead.", language: "python", code: `import uncoil
from agno.agent import Agent
from agno.models.openai import OpenAIChat

uncoil.init()

def get_order(order_id: str) -> str:
    """Look up an order by id."""
    return fetch_order(order_id)

tools = uncoil.trace_tools({"get_order": get_order})

# OpenAI needs reasoning_effort="none" when an agent has tools
agent = Agent(
    model=OpenAIChat(id="${GUIDE_MODELS.openai}", reasoning_effort="none"),
    tools=[tools["get_order"]],
    instructions="Answer in one sentence.",
)

@uncoil.trace_agent(name="agno-support")
def ask(question: str) -> str:
    result = agent.run(question)
    if result.status == "ERROR":  # Agno returns a model error instead of raising it
        raise RuntimeError(result.content)
    return result.content

print(ask("Where is order A1?"))`, time: "2 min" },
      verify("Your agent run"),
    ],
    notes: [
      { title: "Which model calls are recorded", body: "init() records calls that go through the official OpenAI and Anthropic libraries. An Agno model that reaches its provider another way is not recorded by init(); the run and your traced tools still are." },
    ],
    doc: "python",
    faq: [
      { q: "Does tracing change what my Agno agent does?", a: "No. The SDK records a copy of each call and passes your request and the answer through unchanged. If Uncoil is unreachable, the agent keeps running." },
      { q: "Will I see each tool call?", a: "Yes, for tools wrapped with trace_tools or marked with uncoil.observe. Each call is its own step between the model calls, with its input, output and time." },
      { q: "Do I need to change my agent?", a: "No. init(), one decorator around agent.run and trace_tools around your functions are enough. Instructions and models stay as they are." },
    ],
  },
  {
    slug: "nextjs",
    name: "Next.js",
    title: "Trace Next.js AI routes and Server Actions",
    description: "Add tracing to Next.js AI features: route handlers, Server Actions, streaming and tool calls, with the Vercel AI SDK and Uncoil.",
    answer: "To trace a Next.js AI route with Uncoil, wrap the handler's work with traceAgent, wrap the model with the Uncoil middleware, and wrap your tools. Each request becomes one trace with its model calls and tool calls.",
    captures: ["One trace per request to your AI route", "Streaming generations with time to first token", "Tool calls with input and output", "Errors thrown inside the handler"],
    language: "typescript",
    code: `// app/api/chat/route.ts
import { openai } from "@ai-sdk/openai";
import { streamText, wrapLanguageModel } from "ai";
import { traceAgent, uncoilMiddleware } from "@uncoil.dev/sdk";

const model = wrapLanguageModel({ model: openai("${GUIDE_MODELS.openai}"), middleware: uncoilMiddleware() as never });

const handle = traceAgent(async (prompt: string) => {
  const result = streamText({ model, prompt });
  return result.toTextStreamResponse();
}, { name: "chat-route" });

export async function POST(request: Request) {
  const { prompt } = await request.json();
  return handle(prompt);
}`,
    steps: [
      { title: "Install", body: "The Uncoil SDK plus the Vercel AI SDK and a provider.", language: "bash", code: `npm install "@uncoil.dev/sdk" ai @ai-sdk/openai zod` },
      { title: "Add your key", body: "Put the key in .env.local for development and in your Vercel project settings for production.", language: "bash", code: `UNCOIL_API_KEY=uncoil_sk_live_...` },
      { title: "Keep the route on Node.js", body: "Route handlers run on Node.js by default, so there is nothing to set. If the file has a line that sets runtime to edge, remove it: the SDK needs Node.js to keep concurrent requests in separate traces. Leave out a line that sets it to nodejs too, because a Next.js app with Cache Components switched on does not build with it." },
      { title: "Wrap the model and the handler", body: "uncoilMiddleware records every generateText and streamText call made with the wrapped model. traceAgent turns each request into one run. In TypeScript, SDK versions before 0.9.0 need the \"as never\", because their types do not match the AI SDK's. Leave it out in plain JavaScript.", language: "typescript", code: `// app/api/chat/route.ts
import { openai } from "@ai-sdk/openai";
import { streamText, wrapLanguageModel } from "ai";
import { traceAgent, uncoilMiddleware } from "@uncoil.dev/sdk";

const model = wrapLanguageModel({
  model: openai("${GUIDE_MODELS.openai}"),
  middleware: uncoilMiddleware() as never,
});

const handle = traceAgent(async (prompt: string) => {
  const result = streamText({ model, prompt });
  return result.toTextStreamResponse();
}, { name: "chat-route" });

export async function POST(request: Request) {
  const { prompt } = await request.json();
  return handle(prompt);
}` },
      { title: "Add tool calls", body: "traceTools wraps each tool's execute function, so every tool call is its own step with input, output and time.", language: "typescript", code: `import { tool } from "ai";
import { z } from "zod";
import { traceTools } from "@uncoil.dev/sdk";

const tools = traceTools({
  getOrder: tool({
    description: "Look up an order",
    inputSchema: z.object({ id: z.string() }),
    execute: async ({ id }) => ({ id, status: "shipped" }),
  }),
});` },
      { title: "OpenAI or Anthropic library instead", body: "If your route calls the OpenAI or Anthropic library directly, init() records each call. Wrap the function that answers with traceAgent, so one request is one run. Next.js needs two things for it. List the libraries in next.config, or no call is recorded. Call init() in instrumentation.ts, which runs once before the first request, so no call is missed and every route is covered. Put that file in the folder that holds your app folder. If serverExternalPackages is already there, add the names to it.", language: "typescript", code: `// next.config.ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"],
};

export default nextConfig;

// instrumentation.ts
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { init } = await import("@uncoil.dev/sdk");
    await init().ready;
  }
}

// app/api/ask/route.ts
import OpenAI from "openai";
import { traceAgent } from "@uncoil.dev/sdk";

const openai = new OpenAI();

const ask = traceAgent(async (question: string) => {
  const reply = await openai.chat.completions.create({
    model: "${GUIDE_MODELS.openai}",
    messages: [{ role: "user", content: question }],
  });
  return reply.choices[0].message.content;
}, { name: "ask-route" });

export async function POST(request: Request) {
  const { question } = await request.json();
  return Response.json({ answer: await ask(question) });
}` },
      verify("Your route"),
    ],
    notes: [
      { title: "Streaming and serverless", body: "A streamed model call is recorded when its stream ends. Data is sent in the background, so on a serverless host the last spans of a request can be lost if the function is frozen right after it responds. Check the first runs in Tracing after you deploy." },
      { title: "Server Actions", body: "Wrap the function the Server Action calls with traceAgent the same way. Anything marked use server runs on Node.js." },
    ],
    doc: "typescript",
    faq: [
      { q: "Does it work on the edge runtime?", a: "No. The SDK uses Node.js async context. Route handlers run on Node.js unless the file sets runtime to edge, so leave that line out." },
      { q: "Do I need the Vercel AI SDK?", a: "No. You can use traceAgent with any model client, and wrap OpenAI or Anthropic clients directly. The AI SDK middleware is the shortest route when you already use it." },
      { q: "Does it work with the App Router and Server Actions?", a: "Yes. Both run on Node.js, so wrap the function they call with traceAgent." },
      { q: "Will it slow down my route?", a: "The TypeScript SDK sends data in the background and does not wait for Uncoil. If Uncoil cannot be reached, it logs a warning and your route keeps running." },
    ],
  },
];
