import { appHref } from "@/lib/app-links";

// The footer keeps the pages people and search engines use most: product pages, the main
// integrations, docs, the free tools hub and the top comparisons. Everything else is one click
// away from these hubs.
export const FOOTER_GROUPS = [
  ["Product", [["Trace viewer", "/product/trace-viewer"], ["Cost dashboard", "/product/cost-dashboard"], ["Failures", "/product/failures"], ["Evaluations", "/product/evaluation-engine"], ["Live demo", appHref("/demo/project")], ["Pricing", "/pricing"]]],
  ["Developers", [["Docs", "/docs"], ["Quickstart", "/docs/quickstart"], ["TypeScript SDK", "/docs/typescript"], ["Python SDK", "/docs/python"], ["MCP server", "/docs/mcp-server"], ["API reference", "/docs/api"]]],
  ["Works with", [["All integrations", "/integrations"], ["OpenAI Agents SDK", "/integrations/openai-agents-sdk"], ["LangGraph", "/integrations/langgraph"], ["CrewAI", "/integrations/crewai"], ["Pydantic AI", "/integrations/pydantic-ai"], ["Vercel AI SDK", "/integrations/vercel-ai-sdk"]]],
  ["Resources", [["Free tools", "/tools"], ["Token counter", "/tools/token-counter"], ["LLM prices", "/tools/llm-price-comparison"], ["Compare tools", "/compare"], ["vs Langfuse", "/compare/langfuse"], ["vs LangSmith", "/compare/langsmith"], ["Best tools list", "/best-llm-observability-tools"]]],
  ["Company", [["About", "/about"], ["Blog", "/blog"], ["Changelog", "/changelog"], ["For startups", "/startups"], ["How we work", "/how-we-work"], ["Roadmap", "/roadmap"], ["Security", "/security"], ["Contact", "/contact"]]],
] as const;

export const FINE_PRINT = [
  ["Where your data lives", "/security#data"],
  ["Rate limits", "/rate-limits"],
  ["Privacy", "/privacy"],
  ["Terms", "/terms"],
  ["Cookies", "/cookie-policy"],
  ["Status", "/status"],
] as const;

// Google's own deeplink for adding a site to a reader's Google favorites. A plain link, so the
// footer loads no Google script.
export const GOOGLE_FAVORITES_URL = "https://www.google.com/preferences/favorites?q=uncoil.dev";
