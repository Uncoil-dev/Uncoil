/** Every free tool, in one list that feeds the tools index, footer, sitemap, llms.txt and related links. */

import { PRICES_CHECKED_LABEL } from "./models.ts";
import { VENDOR_PRICES_AS_OF } from "./observability-bill.ts";

export type ToolEntry = {
  slug: string;
  /** Short name used in lists and breadcrumbs. */
  name: string;
  /** Search-friendly page title. */
  title: string;
  description: string;
  /** One line for cards. */
  blurb: string;
  /** Tag shown on cards. */
  group: "Debug" | "Cost" | "Build" | "Live";
  /** What the "track it with Uncoil" prompt says on this page. */
  trackLine: string;
};

export const tools: readonly ToolEntry[] = [
  {
    slug: "agent-log-checker",
    name: "Agent log checker",
    title: "Free AI agent log and trace checker",
    description: "Paste an AI agent log or trace and see where it failed, which steps were slow and where tokens were wasted. Free, runs in your browser, nothing is uploaded.",
    blurb: "Paste a log or trace. See where it failed, what was slow and what wasted tokens.",
    group: "Debug",
    trackLine: "Pasting logs by hand works once. Uncoil finds failures, loops and wasted tokens on every run, as they happen.",
  },
  {
    slug: "log-scrubber",
    name: "Log scrubber",
    title: "Free secrets and PII scrubber for prompts, traces and logs",
    description: "Paste a prompt, trace or log and find API keys, passwords, tokens, emails, phone numbers, card numbers and IP addresses. Get a redacted copy to share. Runs in your browser, nothing is uploaded.",
    blurb: "Paste a log. Find leaked keys and personal data, and get a safe copy to share.",
    group: "Debug",
    trackLine: "This cleans one paste. Uncoil's SDK masks keys, emails and card numbers inside your app before every trace is sent.",
  },
  {
    slug: "token-counter",
    name: "Token counter",
    title: "Free token counter for GPT, Claude, Gemini and Llama",
    description: "Count tokens and see the price on every major model at once: GPT, Claude, Gemini, Llama, Mistral, DeepSeek and Grok. Real tokenizer for OpenAI, clearly labelled estimates for the rest.",
    blurb: "Paste text. See the token count and price on GPT, Claude, Gemini and Llama.",
    group: "Cost",
    trackLine: "This counts one prompt. Uncoil counts every call your agent makes and shows the real cost per run.",
  },
  {
    slug: "llm-price-comparison",
    name: "Model price comparison",
    title: "LLM API price comparison and monthly cost calculator",
    description: `Compare the price of every major LLM API in one table, then work out what your app would cost per month on each model. Prices checked ${PRICES_CHECKED_LABEL}.`,
    blurb: "Every model's price in one table, plus what your app costs per month on each.",
    group: "Cost",
    trackLine: "Prices tell you what a model costs on paper. Uncoil shows what your agent actually spends on each one.",
  },
  {
    slug: "prompt-cost-checker",
    name: "Prompt cost checker",
    title: "Free prompt cost checker: make prompts shorter and cheaper",
    description: "Paste a prompt and get a shorter version, the tokens you save and what each call costs on every model. Safe fixes only. Runs in your browser.",
    blurb: "Paste a prompt. Get a shorter, cheaper version and what it costs on each model.",
    group: "Cost",
    trackLine: "Shorter prompts only matter if you can see them add up. Uncoil shows cost per prompt, per step and per run.",
  },
  {
    slug: "prompt-diff",
    name: "Prompt diff",
    title: "Prompt diff: compare two prompt versions and catch dropped rules",
    description: "Paste an old and a new prompt and see every changed word, the instructions that were dropped or reworded, and the token and cost change per call and per month. Free, runs in your browser.",
    blurb: "Compare two prompts. See what changed, which rules went missing and the cost difference.",
    group: "Build",
    trackLine: "A diff shows what you changed. Uncoil marks when a prompt changed in production and shows failures and cost before and after.",
  },
  {
    slug: "context-window-checker",
    name: "Context window checker",
    title: "Context window checker: does my text fit in the model?",
    description: "Paste a document and see whether it fits the context window of GPT, Claude, Gemini, Llama and more, how much room is left and how many pieces you would need.",
    blurb: "Does my document fit in each model's memory?",
    group: "Build",
    trackLine: "Prompts grow quietly as agents run. Uncoil shows the size of every call so you see the overflow before users do.",
  },
  {
    slug: "tool-definition-checker",
    name: "Tool definition checker",
    title: "AI tool and function definition checker",
    description: "Paste your agent's tool or function definitions (OpenAI, Anthropic, MCP, Gemini) and find the mistakes that make agents call tools wrongly. Free, in your browser.",
    blurb: "Paste your tool setup. Find the mistakes that make agents fail.",
    group: "Build",
    trackLine: "A clean definition is half the job. Uncoil shows which tool calls actually fail in production, and why.",
  },
  {
    slug: "ai-api-status",
    name: "AI API status",
    title: "Is OpenAI, Anthropic or Gemini down? Live AI API status",
    description: "Live status of the OpenAI API, Anthropic Claude API, Google Gemini, Mistral, Groq, DeepSeek and more, read straight from each provider's own status page. Updated every minute.",
    blurb: "Is OpenAI or Anthropic down right now? One page for every AI provider.",
    group: "Live",
    trackLine: "Status pages are often late. Uncoil shows errors and slowdowns in your own agent traffic the moment they start.",
  },
  {
    slug: "structured-output-checker",
    name: "Structured output checker",
    title: "Structured output schema checker for OpenAI, Anthropic and Gemini",
    description: "Paste a JSON schema for structured outputs and see whether OpenAI strict mode, Anthropic and Gemini accept it, with the reason and line for each problem, plus a fixed copy all three accept. Free, in your browser.",
    blurb: "Will OpenAI, Anthropic and Gemini accept my JSON schema?",
    group: "Build",
    trackLine: "A valid schema still gets refusals and cut-off answers. Uncoil shows every structured output call that came back wrong, and why.",
  },
  {
    slug: "json-fixer",
    name: "JSON fixer",
    title: "Free AI JSON fixer: repair broken LLM output",
    description: "Paste broken JSON from ChatGPT, Claude or any model and get valid JSON back. Fixes code fences, trailing commas, single quotes, cut-off output and more. Runs in your browser.",
    blurb: "Paste broken AI output. Get valid JSON back.",
    group: "Build",
    trackLine: "Fixing output by hand is a patch. Uncoil shows how often your agent returns broken JSON, and on which prompts.",
  },
  {
    slug: "rate-limit-calculator",
    name: "Rate limit calculator",
    title: "LLM API rate limit calculator: how many users can I handle?",
    description: "Enter your provider's request and token limits and see how many users your AI app can handle before you hit 429 errors. Includes retries and peak traffic. Free.",
    blurb: "How many users can my app handle before I hit my limits?",
    group: "Build",
    trackLine: "Limits are easy to calculate and easy to forget. Uncoil shows every 429 and retry in your real traffic.",
  },
  {
    slug: "prompt-caching-calculator",
    name: "Prompt caching calculator",
    title: "Prompt caching savings calculator for GPT, Claude and Gemini",
    description: "See how much prompt caching saves per month on GPT, Claude, Gemini and more. Enter your prompt size and cache hit rate. Free, runs in your browser.",
    blurb: "How much would prompt caching save me each month?",
    group: "Cost",
    trackLine: "Caching only saves money if calls actually hit it. Uncoil shows tokens and cost on every call so you can see which ones paid full price.",
  },
  {
    slug: "claude-code-cost",
    name: "Coding session cost",
    title: "Claude Code and Codex session cost viewer",
    description: "Open a Claude Code or Codex session file and see what every prompt cost at API prices, with cache hits, models, tool calls and failures. Free, runs in your browser, nothing is uploaded.",
    blurb: "Open a Claude Code or Codex session. See what each prompt cost.",
    group: "Cost",
    trackLine: "One file shows one session. With its plugin on, Uncoil tracks every Claude Code and Codex session, with spend by session and repo.",
  },
  {
    slug: "ai-cost-estimator",
    name: "AI cost estimator",
    title: "Free AI agent cost estimator",
    description: "Estimate what an AI agent will cost per run, per finished task and per month. Free, no sign-up, nothing leaves your browser.",
    blurb: "What will my agent cost per run, per task and per month?",
    group: "Cost",
    trackLine: "This is a plan. Uncoil shows the real number, run by run.",
  },
  {
    slug: "ai-observability-cost-calculator",
    name: "Tracing bill calculator",
    title: "LLM observability pricing calculator: Langfuse, LangSmith, Helicone and Uncoil",
    description: `Enter your agent traffic and see the monthly bill on Langfuse, LangSmith, Helicone and Uncoil. Prices from each vendor's public pricing page, checked ${VENDOR_PRICES_AS_OF}. Free.`,
    blurb: "Same traffic, four bills: what tracing costs on each tool.",
    group: "Cost",
    trackLine: "A calculator guesses the volume. Uncoil counts your real spans, so you pick a plan from facts.",
  },
];

export function getTool(slug: string): ToolEntry {
  const tool = tools.find((t) => t.slug === slug);
  if (!tool) throw new Error(`Unknown tool: ${slug}`);
  return tool;
}

export function relatedTools(tool: ToolEntry) {
  // Start after the current tool so larger groups also link to their later entries.
  const index = tools.findIndex((item) => item.slug === tool.slug);
  const others = [...tools.slice(index + 1), ...tools.slice(0, index)];
  const peers = others.filter((item) => item.group === tool.group);
  const fallback = others.filter((item) => item.group !== tool.group);
  return [...peers, ...fallback].slice(0, 4);
}

export const toolPath = (slug: string) => `/tools/${slug}`;
