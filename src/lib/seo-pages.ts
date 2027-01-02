import { integrationGuides, KEY_STEP, verify } from "./integration-guides";
import { GUIDE_MODELS } from "./guide-models.ts";
import { plans } from "./pricing-plans";
/**
 * Content for the /compare and /integrations/[slug] landing pages.
 * Competitor statements are deliberately high level and conservative; each page tells readers to check the other
 * product's own site for current details. Uncoil statements must match the docs and pricing pages.
 */

export type Faq = { q: string; a: string };

export type Comparison = {
  slug: string;
  name: string;
  /** Blog post with the long-form comparison, if one exists. */
  post?: string;
  oneLine: string;
  theirs: string;
  pickThem: readonly string[];
  pickUncoil: readonly string[];
  rows: readonly (readonly [string, string, string])[];
  faq: readonly Faq[];
  /** Verified plan facts, read from the vendor's public pages on `asOf`. */
  plans?: readonly { name: string; price: string; includes: string }[];
  /** Where the other product wins on the numbers, stated plainly. */
  theirEdge?: readonly string[];
  /** Differences in what a "unit" means, so prices are not compared blindly. */
  unitNote?: string;
  /** Short recent news about the vendor, only if read on an official page. */
  news?: string;
  /** Steps to move from this tool to Uncoil. */
  switching?: readonly string[];
  asOf?: string;
  /** ISO date (YYYY-MM-DD) the facts on this page were last verified. Single source for the page. */
  lastChecked: string;
  sources?: readonly { label: string; href: string }[];
};

const [free, pro, team] = plans;

export const uncoilPlans = [
  { name: free.name, price: "$0", includes: `${free.spans} spans a month, ${free.retention} of history, ${free.members} ${free.members === "1" ? "member" : "members"}, ${free.projects} projects` },
  { name: pro.name, price: `$${pro.monthly} a month`, includes: `${pro.spans} spans a month, ${pro.retention} of history, ${pro.members} members, email and Slack alerts, remote kill switch` },
  { name: team.name, price: `$${team.monthly} a month`, includes: `${team.spans} spans a month, ${team.retention} of history, ${team.members} members, company sign-in, priority support` },
] as const;

export const uncoilRows = {
  tracing: "Traces for agent runs, model calls and tool calls, ingested over OpenTelemetry (OTLP) or the TypeScript and Python SDKs",
  cost: "Cost, tokens and latency per run, with alerts",
  eval: "Evaluation datasets, scores and release gates in the same product",
  region: "EU region available",
} as const;

export const comparisons: readonly Comparison[] = [
  {
    slug: "langfuse",
    lastChecked: "2026-12-22",
    name: "Langfuse",
    post: "langfuse-vs-uncoil",
    oneLine: "Langfuse is an MIT-licensed LLM engineering platform with a hosted cloud (US, EU, Japan and HIPAA regions) and a self-hosted edition. Uncoil is an MIT-licensed observability platform for AI agents with a hosted cloud in the EU and flat monthly prices.",
    theirs: "Open-source tracing, prompt management, datasets and evaluation. You can use their hosted cloud, which has US, EU, Japan and HIPAA regions, or self-host it.",
    pickThem: ["You want to self-host with ready-made Docker Compose or Kubernetes setups", "You want the large open-source community and ecosystem around it", "Prompt management is central to how your team works"],
    pickUncoil: ["You want the same bill every month, with no charge for extra usage", "You want errors grouped with the number of users they hit, and the step that failed marked in each run", "You save many scores and don't want them to count toward the bill"],
    rows: [
      ["Tracing", "Traces, observations and sessions for LLM apps and agents", uncoilRows.tracing],
      ["Hosting", "Hosted cloud (US, EU, Japan, HIPAA regions) or self-hosting", "Managed cloud in the EU, or your own servers (MIT)"],
      ["Open source", "Yes (MIT)", "Yes (MIT), self-hostable"],
      ["Cost tracking", "Token and cost tracking per generation, with cost alerts", uncoilRows.cost],
      ["Evaluation", "Datasets, experiments, LLM judges, code evaluators and annotation queues", uncoilRows.eval],
    ],
    faq: [
      { q: "Is Langfuse only for self-hosting?", a: "No. Langfuse also runs a hosted cloud with separate US, EU, Japan and HIPAA regions, and the open-source edition can be self-hosted. The two are the same product, so the choice is about who operates it." },
      { q: "Is Uncoil an alternative to Langfuse?", a: "Yes. Both trace LLM applications and agents and track cost and quality. Both are open source, and both run as a hosted cloud or on your own servers. Langfuse has the easier self-hosted setup. Uncoil has flat monthly prices." },
      { q: "Is there a free Langfuse alternative?", a: `Yes. Uncoil's free tier, the Free plan, covers ${free.spans} spans a month with ${free.retention} of history, with no card and no servers to run. Langfuse's free tier is its Hobby plan (50k units a month), and its open-source edition is free to self-host if you run the infrastructure.` },
      { q: "Can I use OpenTelemetry with Uncoil instead of a proprietary SDK?", a: "Yes. Uncoil accepts traces and spans over OTLP HTTP, so any OpenTelemetry-instrumented library can send them. The TypeScript and Python SDKs are optional." },
      { q: "Who owns Langfuse now?", a: "ClickHouse, Inc. It acquired Langfuse in January 2026. Langfuse's post says the cloud keeps running as it is, the code stays open source and self-hostable, and no licence changes are planned." },
      { q: "Which is cheaper, Langfuse or Uncoil?", a: `It depends on your volume and what you count. Langfuse bills in units from $29 a month (Core, 100k units, then $8 per extra 100k). Uncoil bills flat from $${pro.monthly} a month for ${pro.spans} spans. A unit and a span are not the same thing, so run your real traffic through both before you decide.` },
    ],
    plans: [
      { name: "Hobby", price: "Free", includes: "50k units a month, 30 days of data, 2 users, 2 alerts" },
      { name: "Core", price: "$29 a month", includes: "100k units a month, then $8 per 100k, 90 days of data, unlimited users" },
      { name: "Pro", price: "$199 a month", includes: "3 years of data, retention controls, SOC 2 and ISO 27001 reports, HIPAA-ready region" },
      { name: "Enterprise", price: "$2,499 a month", includes: "Audit logs, SCIM, custom rate limits, uptime SLA" },
    ],
    theirEdge: [
      `Longer history. Langfuse keeps 90 days on Core and 3 years on Pro. Uncoil keeps ${free.retention} on Free and ${pro.retention} on Pro and Team.`,
      "Open source and self-hostable (Docker Compose, Kubernetes, Terraform). Uncoil is open source (MIT) too, with a managed cloud or self-hosting.",
      "Prompt management, human annotation queues, a larger set of regions (US, EU, Japan, HIPAA) and a bigger community.",
      "A new AI Gateway in public beta, announced on its changelog on 4 November 2026.",
    ],
    unitNote: "Langfuse bills in units: each trace, observation, score and facet result is one. Uncoil bills in spans. A run with ten steps is ten spans, and at least eleven units.",
    news: "ClickHouse acquired Langfuse in January 2026. Langfuse says it stays open source and self-hostable, with no planned licence changes.",
    switching: [
      "Create an Uncoil project and copy its API key.",
      "Point your OpenTelemetry exporter at Uncoil's OTLP endpoint. Langfuse also takes OTLP over HTTP, so most setups only change the URL and the key.",
      "Run both for a week on the same traffic and compare cost and latency numbers.",
      "To bring old runs along, export your Langfuse observations and import them with the Uncoil SDK. Prompts, datasets and scores do not move across.",
    ],
    asOf: "22 December 2026",
    sources: [
      { label: "Langfuse pricing", href: "https://langfuse.com/pricing" },
      { label: "Langfuse joins ClickHouse", href: "https://langfuse.com/blog/joining-clickhouse" },
      { label: "Langfuse OpenTelemetry docs", href: "https://langfuse.com/integrations/native/opentelemetry" },
      { label: "Langfuse on GitHub", href: "https://github.com/langfuse/langfuse" },
    ],
  },
  {
    slug: "langsmith",
    lastChecked: "2026-12-22",
    name: "LangSmith",
    post: "langsmith-vs-uncoil",
    oneLine: "LangSmith is the observability and evaluation product from the LangChain team, hosted in the US, EU or APAC. Uncoil is an agent observability platform with flat monthly prices and MIT-licensed code.",
    theirs: "Tracing for LLM applications, evaluation with offline and online evaluators, and prompt management from the LangChain team, with the tightest fit for LangChain and LangGraph. Self-hosting is an add-on to their Enterprise plan.",
    pickThem: ["Your stack is mostly LangChain or LangGraph", "You want tooling from the framework's own maintainers", "You need a self-hosted deployment with vendor support, or a vendor with SOC 2 Type II"],
    pickUncoil: ["You use several frameworks or call model providers directly", "Several people need access and you don't want to pay per seat", "You want MIT-licensed code you can host without a contract, and can raise its built-in Free plan limits yourself"],
    rows: [
      ["Tracing", "LLM traces for apps and agents, strongest for LangChain and LangGraph", uncoilRows.tracing],
      ["Framework fit", "Built by the LangChain team; also takes traces from other code over OpenTelemetry", "Framework-neutral; works with LangGraph, CrewAI, OpenAI, Anthropic and more"],
      ["Hosting", "Hosted in the US, EU or APAC; self-hosted as an Enterprise add-on", "Managed cloud in the EU, or your own servers (MIT)"],
      ["Cost tracking", "Token and cost tracking, with cost alerts", uncoilRows.cost],
      ["Evaluation", "Datasets, with offline and online evaluators", uncoilRows.eval],
    ],
    faq: [
      { q: "Do I need LangChain to use Uncoil?", a: "No. Uncoil works with any code that emits OpenTelemetry spans, and the docs cover wrappers for OpenAI, Anthropic and LangGraph." },
      { q: "Is Uncoil a LangSmith alternative?", a: "Yes. Both trace agents, track cost and run evaluations. Uncoil charges a flat price for each plan, while LangSmith charges per seat and per trace." },
      { q: "Is there a free LangSmith alternative?", a: `Uncoil's Free plan covers ${free.spans} spans a month with ${free.retention} of history and no card. LangSmith's Developer plan is also free for one seat and up to 5k base traces a month; more seats need Plus at $39 per seat.` },
      { q: "Can I trace LangGraph without LangSmith?", a: "Yes. Uncoil's LangGraph handler is a standard LangChain callback, so it needs no LangSmith account or key. Unset LANGSMITH_TRACING if you only want traces in Uncoil." },
      { q: "How long does LangSmith keep traces?", a: `LangSmith's pricing FAQ says base traces are kept for 14 days and extended traces for 180 days. Upgrading a trace to extended costs extra. Uncoil keeps ${free.retention} on Free and ${pro.retention} on Pro and Team.` },
      { q: "Does LangSmith charge per seat?", a: `Yes. Plus is $39 per seat per month. Uncoil Pro is a flat $${pro.monthly} a month for up to ${pro.members} members, and Team is a flat $${team.monthly} a month for up to ${team.members}.` },
    ],
    plans: [
      { name: "Developer", price: "$0 per seat", includes: "1 seat, up to 5k base traces a month, then pay as you go" },
      { name: "Plus", price: "$39 per seat a month", includes: "Unlimited seats, up to 10k base traces a month, Deployment and Engine access" },
      { name: "Enterprise", price: "Custom", includes: "Self-hosted or hybrid, custom SSO, RBAC and ABAC, support SLA" },
    ],
    theirEdge: [
      "The tightest fit for LangChain and LangGraph, from the team that builds them.",
      "A wider product: deployment, an LLM gateway with fallbacks and cost controls, and a prompt hub.",
      "Self-hosted and hybrid options on Enterprise. Uncoil is open source (MIT) and self-hostable without a contract, but you run it yourself and company sign-in (SAML) is not included.",
      "SOC 2 Type 2 and HIPAA statements on its regions page.",
    ],
    unitNote: "LangSmith counts traces and sells extra products in LangChain Standard Units ($1.00 per LSU). A trace is one whole run, however many steps it has. Uncoil counts each step as a span, so long runs are often cheaper on LangSmith.",
    switching: [
      "Create an Uncoil project and copy its API key.",
      "Replace the LangSmith tracing variables with an OpenTelemetry exporter that points at Uncoil's OTLP endpoint.",
      "Keep LangGraph and LangChain as they are. Only the destination of the traces changes.",
      "Run both side by side for a week, then turn LangSmith off.",
    ],
    asOf: "22 December 2026",
    sources: [
      { label: "LangSmith pricing", href: "https://www.langchain.com/pricing" },
      { label: "LangSmith regions FAQ", href: "https://docs.langchain.com/langsmith/regions-faq" },
    ],
  },
  {
    slug: "helicone",
    lastChecked: "2026-12-22",
    name: "Helicone",
    oneLine: "Helicone is an open-source LLM observability platform and AI gateway, often set up by routing traffic through its proxy. Uncoil watches whole agent runs from instrumentation, with no proxy in your request path.",
    theirs: "Apache-2.0 licensed, self-hostable LLM observability with request logging and analytics, plus AI gateway routing and fallbacks.",
    pickThem: ["You want a gateway in front of providers for routing and fallbacks", "You want the simplest drop-in request logging", "You want an open-source tool you can self-host"],
    pickUncoil: ["You want each agent run as one tree with the step that failed marked", "You want a product in active development: Helicone says it is in maintenance mode", "You want SDK or OpenTelemetry tracing as the main setup, not a side option"],
    rows: [
      ["Setup style", "Proxy or gateway in front of providers, or SDK", "SDK or OpenTelemetry, with no proxy in your request path; optional gateway"],
      ["Unit of observation", "LLM requests, and sessions that group model calls, tool calls and vector database queries", "Whole agent runs with nested model and tool calls"],
      ["Open source", "Yes (Apache 2.0, self-hostable)", "Yes (MIT), self-hostable"],
      ["Cost tracking", "Per-request cost analytics, with cost alerts", uncoilRows.cost],
      ["Evaluation", "Datasets and scoring", uncoilRows.eval],
    ],
    faq: [
      { q: "Does Uncoil sit in the request path?", a: "Not with the SDK or OpenTelemetry. Uncoil receives those traces after the work is done, and your model calls go straight to the provider. Only the optional AI gateway sits in the path, and only for calls you send to it." },
      { q: "Is Helicone still maintained?", a: "In maintenance mode. Mintlify acquired Helicone on 3 March 2026, and Helicone's own post says the service stays live in maintenance mode, with security updates, new models and bug fixes still shipping. Its site now shows a banner saying Helicone is part of Experiential Labs, with details to come." },
      { q: "Can I keep a gateway and use Uncoil?", a: "Yes. A gateway handles routing and fallbacks. Uncoil records what the agent did with the results. You can run both." },
    ],
    plans: [
      { name: "Hobby", price: "Free", includes: "10,000 requests, 1 seat, 7 days of history, 10 logs a minute" },
      { name: "Pro", price: "$79 a month", includes: "Unlimited seats, alerts and reports, 1 month of history, 1,000 logs a minute" },
      { name: "Team", price: "$799 a month", includes: "5 organisations, SOC 2 and HIPAA, 3 months of history, 15,000 logs a minute" },
      { name: "Enterprise", price: "Contact them", includes: "SAML SSO, on-prem, custom MSA" },
    ],
    theirEdge: [
      "A real AI gateway: 100+ models behind one key, with automatic fallbacks and caching.",
      "Open source (Apache 2.0) and self-hostable with Docker Compose.",
      "Drop-in setup. Changing a base URL is the fastest way to start logging.",
    ],
    unitNote: "Helicone bills for requests and storage. Uncoil bills per span, and one agent run holds many spans. Compare using your own traffic.",
    news: "Mintlify acquired Helicone on 3 March 2026. Helicone says the service stays live in maintenance mode: security updates, new models and bug fixes keep shipping. Since then its site shows a banner saying Helicone is now part of Experiential Labs, with details to come.",
    switching: [
      "Create an Uncoil project and copy its API key.",
      "Add the Uncoil SDK or an OpenTelemetry exporter to your agent code.",
      "Keep Helicone as your gateway if you use its routing. Remove only the logging you no longer need.",
      "Check that tool calls now show inside each run.",
    ],
    asOf: "22 December 2026",
    sources: [
      { label: "Helicone joins Mintlify (3 March 2026)", href: "https://www.helicone.ai/blog/joining-mintlify" },
      { label: "Helicone pricing", href: "https://www.helicone.ai/pricing" },
      { label: "Helicone docs", href: "https://docs.helicone.ai/" },
      { label: "Helicone on GitHub", href: "https://github.com/Helicone/helicone" },
    ],
  },
  {
    slug: "arize-phoenix",
    lastChecked: "2026-12-22",
    name: "Arize Phoenix",
    post: "arize-vs-uncoil",
    oneLine: "Phoenix is Arize's free, self-hosted tracing and evaluation tool (Elastic License 2.0); Arize AX is its managed product, now owned by Dynatrace. Uncoil is a managed product built around agent runs, with one flat monthly price.",
    theirs: "Arize Phoenix is self-hosted and source-available under the Elastic License 2.0, with tracing, evaluations, datasets, experiments and prompt management. Arize AX is Arize's managed platform, which also covers classical ML monitoring. Dynatrace completed its purchase of Arize in October 2026.",
    pickThem: ["You want a free tool you run yourself, with the source available", "You also monitor classical ML models and want one vendor for both", "You already run Dynatrace and want AI traces from the same company"],
    pickUncoil: ["Agents are your main workload and you want errors grouped with the number of users they hit", "You want a managed product with a flat price: 200k spans for $19 a month instead of paying per extra span", "You use OpenInference today and want to keep that instrumentation and only change where it sends"],
    rows: [
      ["Focus", "LLM and agent tracing and evaluation; AX adds classical ML monitoring", "AI agent observability and evaluation"],
      ["Hosting", "Phoenix self-hosted; Arize AX managed", "Managed cloud in the EU, or your own servers (MIT)"],
      ["Tracing", "OpenTelemetry with OpenInference conventions", "OpenTelemetry (OpenInference attributes read as is) or the TypeScript and Python SDKs"],
      ["Failures", "Signal in AX groups issues and proposes a fix; 10 a month on Free, 25 on Pro, no cap on Enterprise", "Error groups on every plan with no monthly cap; common errors come with a likely fix"],
      ["Cost tracking", "Token and cost tracking; AX has monitors that alert", uncoilRows.cost],
      ["Evaluation", "Evaluators, datasets and experiments", uncoilRows.eval],
      ["Pricing at volume", "AX Pro: $50 for 50k spans, then $0.0008 per span and $3 per GB", "Flat: $19 for 200k spans, $39 for 1M; stops a little past the limit instead of billing more"],
    ],
    plans: [
      { name: "Phoenix", price: "$0, you host it", includes: "Self-hosted under the Elastic License 2.0; your own server, storage and upgrades" },
      { name: "AX Free", price: "$0", includes: "25k spans and 1 GB a month, 15 days of history" },
      { name: "AX Pro", price: "$50 a month", includes: "50k spans and 10 GB a month, 30 days of history; then $0.0008 per extra span and $3 per extra GB" },
      { name: "AX Enterprise", price: "Custom", includes: "Custom volume and retention, self-hosting, SSO" },
    ],
    theirEdge: [
      "Phoenix is free to run yourself, with the source available, and stays open source after the Dynatrace deal.",
      "A long list of built-in model prices, so cost shows with no setup for most models.",
      "One vendor for LLM apps and classical ML models, and more data regions on AX.",
    ],
    unitNote: "Arize AX counts spans and gigabytes, and bills both past the plan. Uncoil counts spans only. At 200k spans a month that is about $170 on AX Pro before any extra gigabytes, and $19 on Uncoil Pro.",
    news: "Dynatrace completed its purchase of Arize in October 2026. Dynatrace says Phoenix remains available as an open-source project.",
    faq: [
      { q: "What are the best Arize alternatives?", a: "It depends on why you are leaving. For a free tool you host yourself, Langfuse is the closest match to Phoenix. For evaluation-first work, Braintrust. If you live in LangChain, LangSmith. For a managed product focused on agent runs with a flat price, Uncoil. Each has its own comparison page here." },
      { q: "Phoenix vs Datadog: which one should I use?", a: "Phoenix is a free, LLM-focused tool you host yourself. Datadog's product, now called Agent Observability, is part of its hosted monitoring platform and is free up to 40k LLM spans a month. It fits best when the rest of your stack already reports there. If you want neither a server to run nor a platform rollout, a managed agent tool such as Uncoil sits between the two." },
      { q: "Can I keep my OpenInference instrumentation?", a: "Yes. Uncoil reads OpenInference attributes (llm.model_name, llm.token_count.*, input.value, output.value, indexed llm.input_messages and openinference.span.kind) as they are. Point your OpenTelemetry exporter at Uncoil's endpoint with your project key." },
      { q: "Is Arize Phoenix free?", a: "Phoenix is free to self-host under the Elastic License 2.0; you pay for the server and storage. Arize AX, the managed product, has a free plan with 25k spans a month and a Pro plan at $50 a month." },
    ],
    switching: [
      "Create an Uncoil project and copy its API key.",
      "Point your OpenTelemetry exporter at https://eu.cloud.uncoil.dev/api/otel with an Authorization: Bearer header. OpenInference spans need no other change.",
      "Send to both for a week and check that runs, tool calls and cost look right.",
      "Export any datasets you want to keep from Phoenix before you shut it down, since history does not move across.",
    ],
    asOf: "22 December 2026",
    sources: [
      { label: "Arize pricing and usage", href: "https://arize.com/docs/ax/get-started/pricing-and-usage" },
      { label: "Dynatrace completes acquisition of Arize", href: "https://www.dynatrace.com/news/blog/dynatrace-completes-acquisition-of-arize/" },
      { label: "Phoenix on GitHub", href: "https://github.com/Arize-ai/phoenix" },
    ],
  },
  {
    slug: "braintrust",
    lastChecked: "2026-12-22",
    name: "Braintrust",
    post: "braintrust-vs-uncoil",
    oneLine: "Braintrust is centered on evaluation and experiments, with logging and tracing alongside. Uncoil starts from production traces and adds evaluation on top.",
    theirs: "A platform for evaluating and shipping AI products, with logging, tracing, datasets, scoring and a built-in AI assistant. It runs in Braintrust's cloud; Enterprise customers can run the data plane in their own cloud.",
    pickThem: ["Evaluation and experiment workflows are your top priority", "Your team lives in scoring and side-by-side experiment views", "You want unlimited users on every plan"],
    pickUncoil: ["You want traces and errors first, with evaluation built on top", "You want a flat monthly price with a hard limit, instead of paying per GB and per score", "You want to read or self-host the source"],
    rows: [
      ["Starting point", "Evaluation and experiments", "Production traces, then evaluation"],
      ["Tracing", "Logging and tracing through SDKs and OpenTelemetry", uncoilRows.tracing],
      ["Cost tracking", "Token cost per trace and experiment", uncoilRows.cost],
      ["Alerts", "Log and threshold alerts to Slack, webhook or PagerDuty; on the free plan they need on-demand usage", "Alerts by email or Slack on paid plans"],
      ["Hosting", "Braintrust's cloud; data plane in your own cloud on Enterprise", "Managed cloud in the EU, or your own servers (MIT)"],
    ],
    plans: [
      { name: "Starter", price: "$0", includes: "1 GB of data, 10k scores and 10 credits a month, 14 days of history, unlimited users" },
      { name: "Pro", price: "$249 a month", includes: "5 GB of data, 50k scores and 100 credits a month, 30 days of history; more data, scores and credits billed per unit" },
      { name: "Enterprise", price: "Custom", includes: "Custom limits and retention, on-prem or hosted deployment" },
    ],
    unitNote: "Braintrust bills by gigabytes of data sent and by scores, not by spans. Uncoil counts spans. How many spans fit in a gigabyte depends on how large your prompts and outputs are.",
    faq: [
      { q: "Can I build evaluation datasets from production traces in Uncoil?", a: "Yes. Traces can be turned into dataset cases so a real failure becomes a repeatable test. See the evaluation docs." },
      { q: "Does Braintrust have a hard spending limit?", a: "Braintrust's docs say its spend alerts do not interrupt or limit usage. On the free Starter plan, usage that needs credits stops when they run out, unless you turn on on-demand usage. Uncoil plans have a fixed monthly price: Free stops at its limit, and Pro and Team stop a small buffer past theirs, so the bill never grows." },
    ],
    switching: [
      "Create an Uncoil project and copy its API key.",
      "Add the Uncoil SDK, or point an OpenTelemetry exporter at Uncoil's OTLP endpoint.",
      "Run both for a week on the same traffic and check that runs, tool calls and cost look right.",
      "Export what you need from Braintrust before you turn it off, since history does not move across.",
    ],
    asOf: "22 December 2026",
    sources: [
      { label: "Braintrust pricing", href: "https://www.braintrust.dev/pricing" },
      { label: "Braintrust plans and limits", href: "https://docs.braintrust.dev/plans-and-limits" },
      { label: "Braintrust cost monitoring", href: "https://docs.braintrust.dev/admin/billing/monitor-costs" },
    ],
  },
  {
    slug: "opik",
    lastChecked: "2026-12-22",
    name: "Opik",
    oneLine: "Opik is Comet's Apache-2.0 open-source platform for LLM tracing, evaluation and prompt management, free to self-host. Uncoil is a managed platform built around agent runs, with its cloud in the EU.",
    theirs: "Opik is built by Comet. Its README describes it as open-source LLM observability and evaluation for agent tracing, LLM evaluation, prompt management and production monitoring, Apache-2.0 licensed and free to self-host.",
    pickThem: ["You want an open-source tool you can read, change and run yourself", "Prompt management and LLM-as-a-judge metrics are central to your workflow", "You already use Comet for experiment tracking"],
    pickUncoil: ["You want a hosted cloud in the EU without an Enterprise contract", "You want 200k spans for $19 a month and a bill that stops instead of growing", "You want errors grouped with the number of users they hit"],
    rows: [
      ["Focus", "LLM observability, evaluation and prompt management", "AI agent observability and evaluation"],
      ["Open source", "Yes (Apache-2.0)", "Yes (MIT), self-hostable"],
      ["Hosting", "Self-host the full platform, or use Comet's hosted version", "Managed cloud in the EU, or your own servers (MIT)"],
      ["Tracing", "Traces and spans for LLM apps and agents over OpenTelemetry (OTLP), SDKs and integrations", uncoilRows.tracing],
      ["Cost tracking", "Token and cost tracking, with cost alerts", uncoilRows.cost],
      ["Evaluation", "Datasets, experiments and LLM-as-a-judge metrics", uncoilRows.eval],
    ],
    faq: [
      { q: "Is Uncoil an alternative to Opik?", a: "Yes. Both trace LLM apps and agents and help you evaluate quality. Both are open source and self-hostable. Neither has a span limit when you host it yourself. Uncoil also runs as a managed cloud with an EU region." },
      { q: "Can I send OpenTelemetry traces to Uncoil?", a: "Yes. Uncoil accepts spans over OTLP HTTP, so OpenTelemetry-instrumented code can send traces without a proprietary SDK." },
      { q: "Can I move from Opik to Uncoil?", a: "Yes. Create a project, add the Uncoil SDK or OTLP exporter, and run both on the same traffic for a week. History does not move across, so export what you need first." },
    ],
        plans: [
      { name: "Open source", price: "$0, you host it", includes: "No span limit; your own server and storage" },
      { name: "Free cloud", price: "$0", includes: "25k spans a month, 60 days of history, up to 10 people" },
      { name: "Pro cloud", price: "$19 a month", includes: "100k spans a month, then $5 per extra 100k, 60 days of history (up to 400 days for an extra charge), up to 50 people" },
      { name: "Enterprise", price: "Custom", includes: "Custom volume and retention" },
    ],
    unitNote: "Opik and Uncoil both count spans. Opik Pro bills $5 for each extra 100k spans; Uncoil plans stop a little past their limit instead.",
    asOf: "22 December 2026",
    sources: [{ label: "Opik pricing", href: "https://www.comet.com/site/pricing/" }, { label: "Opik on GitHub", href: "https://github.com/comet-ml/opik" }],
  },
  {
    slug: "agentops",
    lastChecked: "2026-12-22",
    name: "AgentOps",
    oneLine: "AgentOps is an observability and developer tool platform for AI agents, with an MIT-licensed SDK and a source-available app. Uncoil is a platform for agent runs with alerts, evaluation and an EU region.",
    theirs: "AgentOps describes itself as an observability and DevTool platform for AI agents. Its README lists step-by-step execution graphs, LLM cost management and self-hosting. The Python SDK is MIT licensed; the app (dashboard and API) is under the Elastic License 2.0, which does not allow offering it as a hosted service. The latest Python SDK release on PyPI is 0.4.21, from August 2025.",
    pickThem: ["You want an automatic trace of CrewAI or AutoGen agents with little setup", "You want to run their app on your own servers for internal use", "You use one of the agent frameworks it lists on its integrations page"],
    pickUncoil: ["You want alerts on cost and failures by email or Slack", "You want evaluation datasets and release gates in the same product", "You want an EU region"],
    rows: [
      ["Focus", "Observability and developer tooling for AI agents", "AI agent observability and evaluation"],
      ["Source", "SDK open source (MIT); app source-available (Elastic License 2.0)", "Yes (MIT), self-hostable"],
      ["Hosting", "Hosted dashboard, or self-host their app", "Managed cloud in the EU, or your own servers (MIT)"],
      ["Debugging", "Trace waterfall and step-by-step execution graphs", "Run view with model calls and tool calls nested in order"],
      ["Cost tracking", "Spend with LLM providers", uncoilRows.cost],
      ["Alerts", "Their README mentions alerting; we found no alert rules in the app's code", "Alerts by email or Slack on paid plans"],
      ["Evaluation", "Their README lists custom eval metrics; we found no evaluation screens in the app's code", uncoilRows.eval],
    ],
    faq: [
      { q: "Is Uncoil an alternative to AgentOps?", a: "Yes. Both trace agent runs and track cost. Uncoil adds alerts, evaluation and release gates, and its source is MIT licensed." },
      { q: "Is AgentOps open source?", a: "Partly. The SDK is MIT licensed. The app is under the Elastic License 2.0, which lets you run it yourself but not offer it to others as a hosted service." },
      { q: "Does Uncoil work with the same agent frameworks?", a: "Uncoil has setup guides for LangChain, LangGraph, CrewAI, AutoGen, the OpenAI Agents SDK, Pydantic AI and more. It also takes OpenTelemetry spans from any other framework." },
      { q: "Can I try Uncoil for free?", a: "Yes. The Free plan needs no card. See the pricing page for the current limits." },
    ],
    plans: [
      { name: "Basic", price: "$0", includes: "Up to 5,000 events" },
      { name: "Pro", price: "From $40 a month", includes: "Unlimited events and log retention, role-based permissions" },
      { name: "Enterprise", price: "Custom", includes: "SSO, self-hosting, SOC 2, HIPAA" },
    ],
    unitNote: "AgentOps counts events and Uncoil counts spans. Compare using your own traffic.",
    switching: [
      "Create an Uncoil project and copy its API key.",
      "Replace the AgentOps SDK with the Uncoil Python or TypeScript SDK, using the setup guide for your framework.",
      "Run both for a week on the same traffic and check that runs, tool calls and cost look right.",
      "Export what you need from AgentOps before you turn it off, since history does not move across.",
    ],
    asOf: "22 December 2026",
    sources: [
      { label: "AgentOps plans", href: "https://www.agentops.ai/" },
      { label: "AgentOps on GitHub", href: "https://github.com/AgentOps-AI/agentops" },
      { label: "AgentOps app license", href: "https://github.com/AgentOps-AI/agentops/blob/main/app/LICENSE" },
      { label: "AgentOps on PyPI", href: "https://pypi.org/project/agentops/" },
    ],
  },
  {
    slug: "logfire",
    lastChecked: "2026-12-22",
    name: "Pydantic Logfire",
    oneLine: "Logfire is Pydantic's general observability platform built on OpenTelemetry, with a Python-first SDK and SQL queries. Uncoil is purpose-built for AI agent runs, cost and evaluation.",
    theirs: "Pydantic Logfire is an observability platform from the team behind Pydantic. Its README says it is an opinionated wrapper around OpenTelemetry, lets you query data with standard SQL, and gives Python-centric insights. The SDK is MIT licensed; the server application is closed source.",
    pickThem: ["You want one tool for your whole Python app, not only the AI parts", "You like querying your telemetry with SQL", "You already use Pydantic and want validation analytics"],
    pickUncoil: ["Agents are your main workload and you want runs, tool calls and cost front and center", "You want a flat monthly price with no charge for extra usage", "You want MIT-licensed code you can host yourself"],
    rows: [
      ["Scope", "General application observability, with LLM and agent support", "Focused on AI agents"],
      ["Built on", "OpenTelemetry (traces, metrics and logs)", "Ingests OpenTelemetry (OTLP) spans"],
      ["Querying", "Standard SQL over your data", "Run, cost and failure views with filters and saved views"],
      ["Cost tracking", "Tokens and estimated cost per model call and per model, with dashboards and alerts", uncoilRows.cost],
      ["Evaluation", "Hosted datasets, experiments, live evals and human review", uncoilRows.eval],
      ["Source", "SDK open source (MIT), server closed", "Yes (MIT), self-hostable"],
    ],
    faq: [
      { q: "Is Uncoil an alternative to Logfire?", a: "For AI agents, yes. Logfire watches a whole application. Uncoil focuses on agent runs, model and tool calls, cost and evaluation." },
      { q: "Can I use Uncoil and Logfire together?", a: "Yes. Both speak OpenTelemetry, so you can keep a general tool for the app and use Uncoil for agent behavior and cost." },
    ],
        plans: [
      { name: "Personal", price: "Free", includes: "10M records a month, 30 days of history, 1 admin and 2 read-only guests" },
      { name: "Team", price: "$49 a month", includes: "10M records a month, then $2 per extra million, 30 days of history, 5 seats" },
      { name: "Growth", price: "$249 a month", includes: "10M records a month, then $2 per extra million, up to 90 days of history, unlimited seats" },
      { name: "Enterprise", price: "Custom", includes: "Custom volume and retention" },
    ],
    unitNote: "Logfire counts records, which include logs and metrics as well as spans, so its numbers are not spans. Compare using your own traffic.",
    asOf: "22 December 2026",
    sources: [{ label: "Logfire pricing", href: "https://pydantic.dev/logfire/pricing" }, { label: "Logfire on GitHub", href: "https://github.com/pydantic/logfire" }],
  },
  {
    slug: "weave",
    lastChecked: "2026-12-22",
    name: "W&B Weave",
    oneLine: "Weave is Weights & Biases' Apache-2.0 toolkit for tracing and evaluating AI agents, priced by data ingested. Uncoil is a managed platform built around agent runs, priced by spans, with alerts and an EU region.",
    theirs: "Weave is built by Weights & Biases. Its README describes it as a toolkit for tracing and evaluating AI agents, with conversations, turns, model calls and tool calls shown in an Agents view. It has a Python SDK and a TypeScript SDK, both Apache-2.0, and accepts OpenTelemetry traces over OTLP HTTP with protobuf.",
    pickThem: ["Your team already tracks models and experiments in Weights & Biases", "You want ready-made tracing for Google ADK", "You want up to 5 people on the free plan"],
    pickUncoil: ["You want pricing you can predict from a count of spans, not megabytes", "You want cost and failure alerts and release gates in the same product as traces", "You want an EU region and no wider ML platform to adopt"],
    rows: [
      ["Focus", "Tracing and evaluating AI agents, inside the W&B platform", "AI agent observability and evaluation"],
      ["SDKs", "Python and TypeScript (Apache-2.0)", "Python and TypeScript"],
      ["OpenTelemetry", "OTLP HTTP with protobuf", "OTLP HTTP with protobuf or JSON"],
      ["Pricing unit", "Data ingested, in GB and MB", "Spans per month"],
      ["Cost tracking", "Automatic cost per model call in the Python SDK; not in the TypeScript SDK", uncoilRows.cost],
      ["Evaluation", "Evaluations of agents and LLM apps", uncoilRows.eval],
      ["Hosting", "Multi-tenant cloud, dedicated cloud or self-managed", "Managed cloud in the EU, or your own servers (MIT)"],
    ],
    plans: [
      { name: "Free", price: "$0", includes: "1 GB of Weave data a month, up to 5 model seats" },
      { name: "Pro", price: "From $60 a month", includes: "1.5 GB of Weave data a month, up to 10 model seats, then $0.10 per MB" },
      { name: "Enterprise", price: "Custom", includes: "Custom seats and data retention, extra data at $0.20 per MB" },
    ],
    theirEdge: ["The Free plan allows up to 5 model seats; Uncoil's Free plan has 2 members", "Pro allows up to 10 model seats; Uncoil Pro has 3 members"],
    unitNote: "Weave counts megabytes of trace data; Uncoil counts spans. A span with long prompts and answers uses more of a Weave allowance than a short one, while on Uncoil every span counts the same. Estimate both from a day of your own traffic before you compare.",
    switching: [
      "Create an Uncoil project and copy its API key.",
      "Add the Uncoil SDK next to Weave, or send OTLP spans over HTTP to Uncoil's endpoint.",
      "Run both on the same traffic for a week and compare runs, cost and alerts.",
      "Export any Weave history you need first; it does not move across.",
    ],
    faq: [
      { q: "Is Uncoil an alternative to W&B Weave?", a: "Yes. Both trace agent runs and evaluate quality. Weave sits inside the Weights & Biases platform and prices by data ingested. Uncoil is a standalone agent product priced by spans, with alerts and an EU region." },
      { q: "Can I keep my OpenTelemetry setup?", a: "Yes. Uncoil takes OTLP over HTTP as protobuf or JSON, so change the endpoint and the key. gRPC is not accepted." },
      { q: "Can I try Uncoil for free?", a: "Yes. The Free plan needs no card. See the pricing page for the current limits." },
    ],
    asOf: "22 December 2026",
    sources: [
      { label: "Weave on GitHub", href: "https://github.com/wandb/weave" },
      { label: "Weave pricing", href: "https://www.coreweave.com/forge-pricing" },
      { label: "Weave OpenTelemetry docs", href: "https://docs.coreweave.com/products/wandb/weave/guides/tracking/otel" },
    ],
  },
  {
    slug: "datadog",
    lastChecked: "2026-12-22",
    name: "Datadog LLM Observability",
    post: "datadog-vs-uncoil",
    oneLine: "Datadog sells agent monitoring, now called Agent Observability, as part of a general monitoring platform. Uncoil only does agents, for a flat monthly price.",
    theirs: "Agent tracing, evaluation and cost tracking inside Datadog's broader monitoring platform. It bills only for calls to a model provider, and the first 40k a month are free.",
    pickThem: ["Your whole company already runs on Datadog and wants one pane of glass", "You want LLM traces next to infrastructure and APM data", "You make fewer than 40k model calls a month, which its free allowance covers", "You need a vendor with SOC 2 or HIPAA"],
    pickUncoil: ["You are past 40k model calls a month and want a flat price of $19 or $39", "You want 90 days of history without paying more for it", "You want MIT-licensed code you can host, and can raise its built-in Free plan limits yourself"],
    rows: [
      ["Scope", "Full monitoring platform with an agent product", "Focused on AI agents"],
      ["Tracing", "Prompts, model calls, tools and agent steps, linked to APM", uncoilRows.tracing],
      ["Cost tracking", "Estimated cost for each model call", uncoilRows.cost],
      ["Evaluation", "LLM judges, custom evaluators, datasets and experiments", uncoilRows.eval],
    ],
    plans: [
      { name: "Free allowance", price: "$0", includes: "40k LLM spans a month, 15 days of history" },
      { name: "Agent Observability", price: "$160 a month", includes: "First 100k LLM spans, 15 days of history, billed yearly. $200 month to month, $240 on demand" },
      { name: "Extra LLM spans", price: "From $3.50 per 10k", includes: "Billed yearly with 15 days of history. $5 on demand, and more for 30, 60 or 90 days" },
    ],
    theirEdge: [
      "Free up to 40k model calls a month, with no charge for tool, workflow or retrieval spans.",
      "Agent runs link to the servers, services and logs around them. Uncoil stores none of those.",
      "Published audit reports, including SOC 2 Type 2. Uncoil has none.",
    ],
    unitNote: "Datadog bills only for LLM spans, which are calls to a model provider. Uncoil counts every recorded step. A run with four model calls and six other steps is four on Datadog and ten on Uncoil.",
    asOf: "22 December 2026",
    sources: [
      { label: "Datadog price list", href: "https://www.datadoghq.com/pricing/list/" },
      { label: "Datadog Agent Observability", href: "https://www.datadoghq.com/products/ai/agent-observability/" },
      { label: "Datadog trust center", href: "https://trust.datadoghq.com/" },
    ],
    faq: [{ q: "Can I use Uncoil and Datadog together?", a: "Yes. You can keep Datadog for infrastructure and send agent runs to Uncoil. If Datadog's own agent product already answers your questions, you don't need both." }],
  },
] as const;

export type IntegrationPage = {
  slug: string;
  name: string;
  title: string;
  description: string;
  answer: string;
  captures: readonly string[];
  language: "typescript" | "python" | "bash";
  code: string;
  doc: string;
  faq: readonly Faq[];
  /** Optional step-by-step setup. When present it replaces the single code block on the page. */
  steps?: readonly IntegrationStep[];
  /** Optional plain notes on what is and is not traced, shown after the steps. */
  notes?: readonly { title: string; body: string }[];
  /** Optional errors people search for, each with the exact message, the usual cause and the fix. */
  troubleshooting?: readonly IntegrationError[];
};

export type IntegrationError = {
  /** The error text as the framework prints it, so the page matches a pasted error. */
  error: string;
  cause: string;
  fix: string;
  language?: "typescript" | "python" | "bash";
  code?: string;
  /** What the run looks like in Uncoil when this happens. */
  inUncoil: string;
};

export type IntegrationStep = {
  title: string;
  body: string;
  language?: "typescript" | "python" | "bash";
  code?: string;
  /** Rough time this step takes, shown on the framework setup pages. */
  time?: string;
};

const coreIntegrationPages: readonly IntegrationPage[] = [
  {
    slug: "langgraph",
    name: "LangGraph",
    title: "LangGraph tracing without LangSmith",
    description: "LangGraph tracing without a LangSmith account: every node, model call and tool call of a graph run as one trace in Uncoil.",
    answer: "LangGraph tracing in Uncoil needs no LangSmith account: add the Uncoil callback handler to your graph. Each node run, model call and tool call becomes a span inside a single trace for the run.",
    captures: ["One trace per graph run", "Spans for nodes, model calls and tools", "Loops and retries visible in order", "Cost and latency per node"],
    language: "typescript",
    code: `import { UncoilLangGraphHandler } from "@uncoil.dev/sdk";

await graph.invoke(input, { callbacks: [new UncoilLangGraphHandler({ name: "my-agent" })] });`,
    doc: "provider-integrations",
    troubleshooting: [
      {
        error: "GraphRecursionError: Recursion limit of 25 reached without hitting a stop condition.",
        cause: "The graph took 25 steps without reaching END. Almost always a conditional edge keeps sending the agent back to the tools node, because the model keeps asking for a tool or the router never sees the answer it waits for.",
        fix: "Find the step that should have ended the loop and fix the router or the tool result. Raise recursionLimit only when the task really needs more steps, and catch the error so one stuck run does not crash the request.",
        language: "typescript",
        code: `import { GraphRecursionError } from "@langchain/langgraph";

try {
  await graph.invoke(input, { recursionLimit: 40 });
} catch (err) {
  if (err instanceof GraphRecursionError) {
    // The agent looped. Return a fallback answer instead of crashing.
  } else throw err;
}`,
        inUncoil: "The run lists every node, model call and tool call in order, so the repeating pair sits one after another. Open the last tool result before the loop starts to see what the router kept reacting to, and the run's cost shows what the loop spent.",
      },
      {
        error: "An assistant message with 'tool_calls' must be followed by tool messages responding to each 'tool_call_id'.",
        cause: "The messages sent to OpenAI hold a tool call with no tool result after it. In LangGraph this usually comes from trimming history between the call and its result, or resuming a thread that stopped halfway through a tool step.",
        fix: "Trim messages so a tool call and its results stay together, and when a run resumes, add a tool message for each unanswered call before the next model call.",
        inUncoil: "The failing model call is marked as an error, with the exact messages it was sent. Compare them with the steps before it to see which tool result went missing.",
      },
    ],
    faq: [
      { q: "Do I need LangSmith to trace LangGraph?", a: "No. The Uncoil handler is a standard LangChain callback, so it needs no LangSmith account or API key. If LANGSMITH_TRACING is set, LangGraph also keeps sending runs to LangSmith; unset it to keep traces only in Uncoil." },
      { q: "Do I have to use LangChain to trace LangGraph?", a: "Uncoil traces LangGraph through its integration; for other frameworks you can use OpenTelemetry." },
    ],
  },
  {
    slug: "crewai",
    name: "CrewAI",
    title: "CrewAI tracing and monitoring for every crew run",
    description: "CrewAI tracing and monitoring in Uncoil: every agent model call, tool call, token and failure in one run. Five-minute Python setup with copy-paste code.",
    answer: "For CrewAI tracing and monitoring in Uncoil, call uncoil.init() once at startup and wrap crew.kickoff() in trace_agent. Every model call your agents make joins one run for the crew, and you can add tool calls with one more line.",
    captures: ["One run per crew kickoff", "Each agent's model calls with tokens and time", "Tool calls with input and output", "Failures and retries in order"],
    language: "python",
    code: `import uncoil

uncoil.init()  # once, at startup

@uncoil.trace_agent(name="research-crew")
def run_crew(topic: str):
    return crew.kickoff(inputs={"topic": topic})`,
    steps: [
      { title: "Install", body: "The Uncoil SDK sits next to CrewAI. It needs no other package.", language: "bash", code: `pip install uncoil-sdk crewai`, time: "1 min" },
      KEY_STEP,
      { title: "Switch tracing on", body: "Call init() once, before you build your crew. CrewAI talks to its models through the OpenAI and Anthropic libraries, and init() records those calls with tokens, time and errors.", language: "python", code: `import uncoil

uncoil.init()`, time: "1 min" },
      { title: "Wrap the crew run", body: "trace_agent turns one kickoff into one run. The model calls of every agent in the crew appear inside it, in order.", language: "python", code: `import uncoil
from crewai import LLM, Agent, Task, Crew

uncoil.init()

# OpenAI needs reasoning_effort="none" as soon as an agent has tools
llm = LLM(model="${GUIDE_MODELS.openai}", reasoning_effort="none")

researcher = Agent(
    role="Researcher",
    goal="Find facts about {topic}",
    backstory="You check sources before you answer.",
    llm=llm,
)
task = Task(description="Research {topic}", expected_output="One short paragraph", agent=researcher)
crew = Crew(agents=[researcher], tasks=[task])

@uncoil.trace_agent(name="research-crew")
def run_crew(topic: str):
    return crew.kickoff(inputs={"topic": topic})

print(run_crew("agent observability"))`, time: "1 min" },
      { title: "Trace your tools", body: "Put uncoil.observe on the line under CrewAI's tool decorator, in that order. Each call becomes its own step with its input, output, time and any error. Keep the docstring: CrewAI needs it.", language: "python", code: `import uncoil
from crewai import Agent
from crewai.tools import tool

@tool("web_search")
@uncoil.observe(type="tool")
def web_search(query: str) -> str:
    """Search the web."""
    return run_search(query)

researcher = Agent(role="Researcher", goal="Find facts", backstory="...", llm=llm, tools=[web_search])`, time: "1 min" },
      verify("Your crew"),
    ],
    notes: [
      { title: "Which model calls are recorded", body: "Calls that CrewAI sends through the OpenAI or Anthropic libraries are recorded. A model that CrewAI reaches another way, for example through LiteLLM, is not recorded by init(). The crew run and your tools still are." },
      { title: "Keep the docstring on tools", body: "CrewAI builds the tool description from the function's docstring and fails without one. uncoil.observe keeps the docstring, so your tools work as before." },
    ],
    troubleshooting: [
      {
        error: "Maximum iterations reached. Requesting final answer.",
        cause: "An agent used up max_iter (25 by default) or max_execution_time before it wrote its final answer. Usually it keeps calling tools because a tool result does not give it what the task asks for.",
        fix: "Find the tool result the agent kept rejecting and make it clearer, or make the task's expected_output something the tools can deliver. Set max_iter on the agent yourself so the limit is a choice, not a surprise.",
        language: "python",
        code: `researcher = Agent(
    role="Researcher",
    goal="Find facts about {topic}",
    backstory="You check sources before you answer.",
    max_iter=10,             # stop sooner and see why
    max_execution_time=120,  # seconds
)`,
        inUncoil: "Every model call and tool call of the crew is a step in order, so you can count the iterations and read the tool result just before each new try. The run's cost shows what the extra iterations spent.",
      },
      {
        error: "I tried reusing the same input, I must stop using this action input. I'll try something else instead.",
        cause: "The agent called the same tool with the same input it already used. CrewAI blocks the repeat and tells the model to try something else, which costs a model call and often starts a loop.",
        fix: "Make the tool return a clear answer the first time, including a plain message when it finds nothing, so the agent does not try again. If the agent needs to check again later, let the tool take an extra input such as a page number, so a real second call is not the same call.",
        inUncoil: "The tool calls with identical input sit next to each other in the run, with the first result shown, so you can see what the agent did not accept.",
      },
    ],
    doc: "python",
    faq: [
      { q: "Can I see which agent in a crew caused a failure?", a: "Yes. Each model call and tool call is its own step in the run, so you open the failing one and see its input, error and time." },
      { q: "Does tracing change what my crew does?", a: "No. The SDK records a copy of each call, and your prompts and answers are not changed. In SDK versions before 0.9.0, streamed OpenAI chat calls get one extra last chunk with the token counts and an empty choices list. If the SDK cannot reach Uncoil, your crew keeps running." },
      { q: "Do I need to change my agents or tasks?", a: "No. init() and one decorator are enough. Your agents, tasks and prompts stay as they are." },
      { q: "Is personal data in prompts sent to Uncoil?", a: "The SDK masks emails, card numbers and common phone formats in prompts and answers before it sends anything, unless you switch that off. It matches patterns, so treat it as a safety net and not a guarantee." },
      { q: "Can I use it with the Uncoil cost view?", a: "Yes. Tokens are recorded for every traced call. Well-known models are priced from public list prices. Use calculate_cost for your own rates." },
    ],
  },
  {
    slug: "vercel-ai-sdk",
    name: "Vercel AI SDK",
    title: "Vercel AI SDK tracing for generateText and streamText",
    description: "Vercel AI SDK tracing in Uncoil for generateText and streamText: model calls, tools, tokens and failures in one run. Five-minute TypeScript setup with copy-paste code.",
    answer: "For Vercel AI SDK tracing in Uncoil, wrap your model with uncoilMiddleware and your handler with traceAgent. Every generateText and streamText call becomes a step in one run, and traceTools adds your tools.",
    captures: ["One run per request or agent call", "generateText and streamText calls with tokens and time to first token", "Tool calls per step with input and output", "Errors thrown inside a step"],
    language: "typescript",
    code: `import { wrapLanguageModel } from "ai";
import { openai } from "@ai-sdk/openai";
import { traceAgent, uncoilMiddleware } from "@uncoil.dev/sdk";

const model = wrapLanguageModel({
  model: openai("${GUIDE_MODELS.openai}"),
  middleware: uncoilMiddleware() as never,
});`,
    steps: [
      { title: "Install", body: "The Uncoil SDK sits next to the AI SDK and the provider you already use. The examples use top-level await, so a plain script project has to use ES modules, which the first line sets. A Next.js app does not need it.", language: "bash", code: `npm pkg set type=module
npm install "@uncoil.dev/sdk" ai @ai-sdk/openai zod`, time: "1 min" },
      KEY_STEP,
      { title: "Wrap the model", body: "wrapLanguageModel is part of the AI SDK. uncoilMiddleware records every generateText, streamText and generateObject call made with the wrapped model: input, output, tokens and errors. In TypeScript, SDK versions before 0.9.0 need the \"as never\", because their types do not match the AI SDK's. Leave it out in plain JavaScript.", language: "typescript", code: `import { openai } from "@ai-sdk/openai";
import { wrapLanguageModel } from "ai";
import { uncoilMiddleware } from "@uncoil.dev/sdk";

export const model = wrapLanguageModel({
  model: openai("${GUIDE_MODELS.openai}"),
  middleware: uncoilMiddleware() as never,
});`, time: "1 min" },
      { title: "Wrap the call in a run", body: "traceAgent turns one call into one run, so the model calls of a multi-step generation sit together in the trace. Save it as answer.ts next to model.ts and run it with npx tsx answer.ts.", language: "typescript", code: `import { generateText } from "ai";
import { traceAgent } from "@uncoil.dev/sdk";
import { model } from "./model";

export const answer = traceAgent(async (question: string) => {
  const { text } = await generateText({ model, prompt: question });
  return text;
}, { name: "answer" });

console.log(await answer("Where is order A1?"));`, time: "1 min" },
      { title: "Trace your tools", body: "traceTools wraps each tool's execute function, so every tool call is its own step with input, output and time.", language: "typescript", code: `import { generateText, stepCountIs, tool } from "ai";
import { z } from "zod";
import { traceAgent, traceTools } from "@uncoil.dev/sdk";
import { model } from "./model";

const tools = traceTools({
  getOrder: tool({
    description: "Look up an order",
    inputSchema: z.object({ id: z.string() }),
    execute: async ({ id }) => ({ id, status: "shipped" }),
  }),
});

export const answer = traceAgent(async (question: string) => {
  const { text } = await generateText({ model, tools, stopWhen: stepCountIs(5), prompt: question });
  return text;
}, { name: "order-bot" });`, time: "1 min" },
      verify("Your call"),
    ],
    troubleshooting: [
      {
        error: "generateText returns empty text after a tool call",
        cause: "generateText stops after one step unless you say otherwise. The model asks for a tool in that step, the tool runs, and the call returns before the model writes an answer, so text is empty and the answer was never written.",
        fix: "Allow more steps with stopWhen, so the model can read the tool result and answer. Keep a limit, so a loop cannot run forever.",
        language: "typescript",
        code: `import { generateText, stepCountIs } from "ai";

const { text, steps } = await generateText({
  model,
  tools,
  stopWhen: stepCountIs(5), // tool call, then the answer
  prompt: question,
});`,
        inUncoil: "The run shows each step with its model call and tool calls, so a run that ends right after a tool call is easy to see next to one that answered.",
      },
      {
        error: "AI_NoSuchToolError: Model tried to call unavailable tool",
        cause: "The model asked for a tool name that is not in the tools you passed. It happens when the system prompt mentions a tool you removed, or when tools change between steps.",
        fix: "Keep the prompt and the tools object in step, and pass every tool the prompt talks about. Check the tool name in the error against your tools object.",
        inUncoil: "The model step keeps the name of the tool the model asked for, and no tool step follows it. The AI SDK sends the error back to the model, so the run itself is not marked as failed.",
      },
    ],
    notes: [
      { title: "Next.js route handlers", body: "The same three pieces work inside a route handler or Server Action. Routes run on Node.js by default; do not set the runtime to edge. The full route example is on the Next.js page." },
      { title: "Needs Node.js", body: "The SDK keeps concurrent requests in separate runs with Node.js features, so it does not run on the edge runtime." },
    ],
    doc: "typescript",
    faq: [
      { q: "Does it work with Next.js route handlers?", a: "Yes. The TypeScript SDK traces server-side code including route handlers and Server Actions. Both run on Node.js by default. The edge runtime is not supported." },
      { q: "Are streamed answers traced?", a: "Yes. streamText calls are recorded as the stream finishes, with the time to first token and the tokens the provider reports." },
      { q: "Does the middleware change my output?", a: "No. It watches the stream and passes every part through unchanged. If Uncoil is unreachable, your call still works." },
      { q: "Which provider packages work?", a: "Any provider that works with wrapLanguageModel, such as OpenAI, Anthropic and Google. The provider and model name are read from the model you wrap." },
      { q: "Can I use OpenTelemetry instead?", a: "Only in part. AI SDK 7 with @ai-sdk/otel can send its model calls over HTTP. From AI SDK 5 and 6 you get much less, so use the middleware there. It records model calls and tool calls in all three versions." },
    ],
  },
  {
    slug: "llamaindex",
    name: "LlamaIndex",
    title: "Trace LlamaIndex agents and RAG",
    description: "Trace LlamaIndex queries, retrieval and agent steps in Uncoil with one line of the Python SDK, with tokens, latency and cost per run.",
    answer: "To trace LlamaIndex with Uncoil, install uncoil-sdk with the llamaindex extra and call uncoil.llamaindex_instrument() once at startup. It hooks into LlamaIndex's instrumentation, so every query, retrieval, model call and tool call becomes a step in one trace, with the model name and tokens.",
    captures: ["One trace per query or agent run", "Retrieval and embedding as their own steps", "Model calls with tokens and cost", "Tool calls, errors and slow steps in order"],
    language: "python",
    code: `# pip install "uncoil-sdk[llamaindex]"
import uncoil

uncoil.llamaindex_instrument()  # once, before you build indexes or agents

index = VectorStoreIndex.from_documents(documents)
response = index.as_query_engine().query("What changed in the refund policy?")`,
    troubleshooting: [
      {
        error: "Max iterations of 20 reached! Either something went wrong, or you can increase the max iterations with `.run(.., max_iterations=...)` or use `early_stopping_method='generate'` to generate a final response instead.",
        cause: "A LlamaIndex agent took 20 model turns (the default) without writing a final answer. Usually it keeps calling a tool because the tool result does not give it what it needs, or the model keeps asking for a tool that fails.",
        fix: "Find the tool result the agent kept retrying and make it clearer, including a plain message when it finds nothing. Raise max_iterations only when the task really needs more turns, or pass early_stopping_method=\"generate\" so the agent answers with what it has instead of raising.",
        language: "python",
        code: `response = await agent.run(
    "Summarise the open tickets",
    max_iterations=10,                # fail sooner and see why
    early_stopping_method="generate",  # answer instead of raising
)`,
        inUncoil: "Each model call and tool call of the agent is a step in order, so you can count the turns and read the tool result just before each retry. The run's cost shows what the extra turns spent.",
      },
    ],
    doc: "python",
    faq: [
      { q: "Can I see which retrieved chunks led to a bad answer?", a: "Yes. Retrieval is recorded as its own step in the run, with the query and the returned nodes, so you can open it next to the model call that used it." },
      { q: "Do I need to change my query engines or agents?", a: "No. llamaindex_instrument() registers handlers on LlamaIndex's own instrumentation dispatcher, so your indexes, engines and agents stay as they are." },
    ],
  },
  {
    slug: "autogen",
    name: "AutoGen",
    title: "AutoGen tracing for multi-agent chats",
    description: "AutoGen tracing in Uncoil: conversations, tool execution and model calls, recorded with the Python SDK.",
    answer: "For AutoGen tracing in Uncoil, call uncoil.init(), pass your tools through trace_tools and wrap the conversation in trace_agent.",
    captures: ["One trace per conversation", "Each tool you pass through trace_tools", "Model calls with tokens and cost", "Loops and failed turns"],
    language: "python",
    code: `import uncoil
from autogen_agentchat.agents import AssistantAgent
from autogen_agentchat.teams import RoundRobinGroupChat
from autogen_ext.models.openai import OpenAIChatCompletionClient

uncoil.init()  # records the OpenAI and Anthropic calls AutoGen makes

async def get_order(order_id: str) -> str:
    """Look up an order."""
    return f"Order {order_id} has shipped"

tools = uncoil.trace_tools({"get_order": get_order})

support = AssistantAgent(
    "support",
    model_client=OpenAIChatCompletionClient(
        model="${GUIDE_MODELS.openai}",
        reasoning_effort="none",  # OpenAI needs this when an agent has tools
        # AutoGen does not know this model yet, so describe it
        model_info={"vision": True, "function_calling": True, "json_output": True, "structured_output": True, "family": "unknown"},
    ),
    tools=list(tools.values()),
    reflect_on_tool_use=True,
)
team = RoundRobinGroupChat([support], max_turns=1)

@uncoil.trace_agent(name="autogen-team")
async def run_team(task: str):
    with uncoil.span("team-run", type="agent", input=task):
        return await team.run(task=task)`,
    steps: [
      { title: "Install", body: "AutoGen's agent package, its OpenAI model client and the Uncoil SDK.", language: "bash", code: `pip install uncoil-sdk autogen-agentchat "autogen-ext[openai]"`, time: "1 min" },
      KEY_STEP,
      { title: "Switch tracing on and wrap your tools", body: "init() records the model calls. AutoGen runs your tools itself, so pass them through trace_tools before you give them to an agent. Each tool call is then a step with its input, output and error. Write your tools with async def: AutoGen runs plain functions in another thread, so their steps land outside the run.", language: "python", code: `import uncoil
from autogen_agentchat.agents import AssistantAgent
from autogen_agentchat.teams import RoundRobinGroupChat
from autogen_ext.models.openai import OpenAIChatCompletionClient

uncoil.init()  # records the OpenAI and Anthropic calls AutoGen makes

async def get_order(order_id: str) -> str:
    """Look up an order."""
    return f"Order {order_id} has shipped"

tools = uncoil.trace_tools({"get_order": get_order})

support = AssistantAgent(
    "support",
    model_client=OpenAIChatCompletionClient(
        model="${GUIDE_MODELS.openai}",
        reasoning_effort="none",  # OpenAI needs this when an agent has tools
        # AutoGen does not know this model yet, so describe it
        model_info={"vision": True, "function_calling": True, "json_output": True, "structured_output": True, "family": "unknown"},
    ),
    tools=list(tools.values()),
    reflect_on_tool_use=True,
)
team = RoundRobinGroupChat([support], max_turns=1)`, time: "2 min" },
      { title: "Wrap the conversation", body: "trace_agent turns one team run into one trace.", language: "python", code: `@uncoil.trace_agent(name="autogen-team")
async def run_team(task: str):
    with uncoil.span("team-run", type="agent", input=task):
        return await team.run(task=task)`, time: "1 min" },
      verify("Your team run"),
    ],
    notes: [
      { title: "Streamed answers", body: "In Python SDK versions before 0.9.0, model_client_stream=True fails once init() is on. Leave it off on those versions." },
    ],
    troubleshooting: [
      {
        error: "AutoGen group chat never stops",
        cause: "A team such as RoundRobinGroupChat keeps passing turns until a termination condition is met. Without one, or with a stop word the agents never say, it runs until you kill it.",
        fix: "Always give the team a termination condition, and combine a stop word with a message limit so a missed stop word cannot run forever.",
        language: "python",
        code: `from autogen_agentchat.conditions import MaxMessageTermination, TextMentionTermination
from autogen_agentchat.teams import RoundRobinGroupChat

stop = TextMentionTermination("TERMINATE") | MaxMessageTermination(12)
team = RoundRobinGroupChat([writer, critic], termination_condition=stop)`,
        inUncoil: "Each turn's model call and each traced tool is a step in one run, so you can see how many turns the chat took and which agent should have ended it.",
      },
    ],
    doc: "python",
    faq: [{ q: "Can I use OpenTelemetry instead of the SDK?", a: "Only in part. AutoGen's own OpenTelemetry spans hold no prompts, model calls or tokens, and one chat is split over many runs. Use the SDK setup above to see the whole conversation." }],
  },
  {
    slug: "mastra",
    name: "Mastra",
    title: "Trace Mastra agents and workflows",
    description: "Trace Mastra agents, workflows, model calls and tools in Uncoil with one exporter. Short TypeScript setup with copy-paste code.",
    answer: "To trace Mastra with Uncoil, add UncoilMastraExporter to Mastra's observability config. Every agent run, workflow, model call and tool call is then recorded as one trace, with tokens and cost.",
    captures: ["One trace per agent or workflow run", "Model calls with input, output, tokens and cost", "Tool calls with input and output", "Errors at the step where they happened"],
    language: "typescript",
    code: `import { Mastra } from "@mastra/core";
import { Observability } from "@mastra/observability";
import { UncoilMastraExporter } from "@uncoil.dev/sdk";

export const mastra = new Mastra({
  agents: { support }, // your own agents
  observability: new Observability({
    configs: {
      default: { serviceName: "my-app", exporters: [new UncoilMastraExporter({ name: "my-app" }) as never] },
    },
  }),
});`,
    steps: [
      { title: "Install", body: "The exporter is in the Uncoil SDK. Mastra's own observability package runs it. The call below uses top-level await, so a plain script project has to use ES modules, which the first line sets.", language: "bash", code: `npm pkg set type=module
npm install "@uncoil.dev/sdk" @mastra/core @mastra/observability`, time: "1 min" },
      KEY_STEP,
      { title: "Add the exporter", body: "Put it in the config of the Mastra instance that holds your agents, for example in mastra.ts. In TypeScript, SDK versions before 0.9.0 need the \"as never\", because their types do not match Mastra's. Leave it out in plain JavaScript.", language: "typescript", code: `import { Mastra } from "@mastra/core";
import { Observability } from "@mastra/observability";
import { UncoilMastraExporter } from "@uncoil.dev/sdk";

export const mastra = new Mastra({
  agents: { support }, // your own agents
  observability: new Observability({
    configs: {
      default: { serviceName: "my-app", exporters: [new UncoilMastraExporter({ name: "my-app" }) as never] },
    },
  }),
});`, time: "2 min" },
      { title: "Call the agent through Mastra", body: "Get the agent from the mastra object, so its calls go through the exporter. An agent that is not in the agents list is not traced. Run your file with npx tsx, for example npx tsx run.ts.", language: "typescript", code: `import { mastra } from "./mastra";

const agent = mastra.getAgent("support");
const result = await agent.generate("Where is order A1?");
console.log(result.text);`, time: "1 min" },
      verify("Your agent"),
    ],
    notes: [
      { title: "Leave traceAgent and traceTools out", body: "The exporter already records the agent run and its tools. Wrapping the same agent with traceAgent or traceTools records them a second time." },
      { title: "Keeping content out", body: "Pass captureInput: false or captureOutput: false to the exporter to record steps, tokens and errors without the text." },
    ],
    doc: "mastra",
    faq: [{ q: "Are the model calls inside Mastra recorded?", a: "Yes. Each answer the agent generates is one model step with its input, output, model and tokens. If the agent used tools on the way, the tokens of all its calls to the model are added up on that step. Uncoil adds the cost for models with a known price." }],
  },
  {
    slug: "pydantic-ai",
    name: "Pydantic AI",
    title: "Pydantic AI tracing: agent runs, tools and retries",
    description: "Pydantic AI tracing in Uncoil: agent runs, tool calls and model usage in Uncoil with the Python SDK. Short setup with copy-paste code.",
    answer: "For Pydantic AI tracing in Uncoil, call uncoil.init() once at startup and wrap your agent run in trace_agent. Model calls made through the OpenAI or Anthropic libraries join one run, and trace_tools adds your tools as steps.",
    captures: ["One trace per agent run", "Tool calls and validation failures", "Model usage and cost", "Retries in order"],
    language: "python",
    code: `import uncoil

@uncoil.trace_agent(name="pydantic-agent")
async def ask(question: str):
    with uncoil.span("agent-run", type="agent", input=question):
        result = await agent.run(question)
        return result.output`,
    steps: [
      { title: "Install", body: "The Uncoil SDK sits next to Pydantic AI.", language: "bash", code: `pip install uncoil-sdk pydantic-ai`, time: "1 min" },
      KEY_STEP,
      { title: "Switch tracing on", body: "Call init() once at startup, before you build your agent. Pydantic AI reaches OpenAI and Anthropic models through their official libraries, and init() records those calls with tokens, time and errors.", language: "python", code: `import uncoil

uncoil.init()`, time: "1 min" },
      { title: "Wrap the agent run", body: "trace_agent turns one agent run into one run in Uncoil. The model calls inside it appear as steps, in order.", language: "python", code: `import uncoil
from pydantic_ai import Agent

uncoil.init()

agent = Agent("openai:${GUIDE_MODELS.openai}", instructions="Answer in one sentence.")

@uncoil.trace_agent(name="pydantic-agent")
async def ask(question: str):
    result = await agent.run(question)
    return result.output`, time: "1 min" },
      { title: "Trace your tools", body: "Wrap the plain function with trace_tools, then pass it to the agent. Each call becomes its own step with its input, output and time. The signature and docstring are kept, so Pydantic AI builds the same tool schema. For a function under @agent.tool_plain or @agent.tool, put @uncoil.observe(type=\"tool\") on the line below that decorator instead. If the tool takes a RunContext, add capture_input=False so your dependencies are not recorded.", language: "python", code: `import uncoil

def get_order(order_id: str) -> str:
    """Look up an order by id."""
    return lookup(order_id)

traced = uncoil.trace_tools({"get_order": get_order})
agent = Agent("openai:${GUIDE_MODELS.openai}", tools=[traced["get_order"]])`, time: "1 min" },
      verify("Your agent"),
    ],
    notes: [
      { title: "Tools that take a RunContext", body: "observe records every argument, so a tool under @agent.tool records its RunContext with your dependencies in it. If those hold anything private, use @uncoil.observe(type=\"tool\", capture_input=False)." },
      { title: "Which model calls are recorded", body: "Calls that Pydantic AI sends through the OpenAI or Anthropic libraries are recorded. Other providers, such as Gemini or Groq, are not recorded by init(). The agent run and your tools still are." },
      { title: "OpenTelemetry is not covered here", body: "This page covers the Python SDK only. Sending Pydantic AI's own OpenTelemetry spans to Uncoil is not part of these steps." },
    ],
    troubleshooting: [
      {
        error: "pydantic_ai.exceptions.UsageLimitExceeded: The next request would exceed the request_limit of 50",
        cause: "One agent run made 50 model requests, the default limit. The model keeps calling tools, or keeps retrying an output that fails validation.",
        fix: "Find the request where the run should have ended and fix that tool or output. Set your own UsageLimits so the limit fits the task, and catch the error to answer with a fallback.",
        language: "python",
        code: `from pydantic_ai.exceptions import UsageLimitExceeded
from pydantic_ai.usage import UsageLimits

try:
    result = await agent.run(prompt, usage_limits=UsageLimits(request_limit=15))
except UsageLimitExceeded:
    ...  # the agent looped: return a fallback answer`,
        inUncoil: "Each model request and tool call is a step in the run, so a repeating tool call or a retry loop is easy to spot, with the tokens and cost it used.",
      },
      {
        error: "pydantic_ai.exceptions.OutputRetriesExceeded: Exceeded maximum output retries (1)",
        cause: "The model's answer did not match your output type, and the retry failed too. Older versions raise UnexpectedModelBehavior: Exceeded maximum retries (1) for output validation. Large or strict output types and vague field descriptions are the usual cause.",
        fix: "Read the validation error the model got back, then describe the fields more clearly or loosen the type. Allow a few more tries with retries={'output': 3} on the agent (output_retries in older versions).",
        inUncoil: "Each retry is its own step, with the answer the model gave and the validation error it got back, so you can see which field kept failing.",
      },
    ],
    doc: "python",
    faq: [{ q: "Will I see structured-output retries?", a: "Yes. Each retry is a separate step inside the run, so you can see why validation failed." }],
  },
  {
    slug: "openai-agents-sdk",
    name: "OpenAI Agents SDK",
    title: "OpenAI Agents SDK tracing: runs, tools and handoffs",
    description: "OpenAI Agents SDK tracing in Uncoil: every model call, tool call, token and failure in one run. Five-minute Python setup with copy-paste code.",
    answer: "For OpenAI Agents SDK tracing in Uncoil, call uncoil.init() once at startup and wrap your Runner call in trace_agent. Every model call the agent makes joins one run, and one more line adds your function tools.",
    captures: ["One run per Runner call", "Model calls from every agent, handoffs included", "Function tool calls with input and output", "Tokens, time and errors per call"],
    language: "python",
    code: `import uncoil
from agents import Runner

uncoil.init()  # once, at startup

@uncoil.trace_agent(name="support-triage")
async def triage(message: str):
    result = await Runner.run(agent, message)
    return result.final_output`,
    steps: [
      { title: "Install", body: "The Uncoil SDK sits next to the Agents SDK and the OpenAI library.", language: "bash", code: `pip install uncoil-sdk openai-agents`, time: "1 min" },
      KEY_STEP,
      { title: "Switch tracing on", body: "Call init() once at startup. The Agents SDK calls OpenAI through the official library, so every model call it makes is recorded with tokens, time and errors.", language: "python", code: `import uncoil

uncoil.init()`, time: "1 min" },
      { title: "Wrap the run", body: "trace_agent turns one Runner call into one run. Every model call the agent makes is a step inside it.", language: "python", code: `import uncoil
from agents import Agent, Runner

uncoil.init()

agent = Agent(name="Support", instructions="Answer in one sentence.", model="${GUIDE_MODELS.openai}")

@uncoil.trace_agent(name="support-triage")
async def triage(message: str):
    result = await Runner.run(agent, message)
    return result.final_output

# asyncio.run(triage("Can I get a refund?"))`, time: "1 min" },
      { title: "Trace your function tools", body: "Put uncoil.observe on the line under function_tool, in that order. Each call becomes its own step between the two model calls, with its input, output, time and any error. If the tool takes a context argument, add capture_input=False so your context object is not recorded.", language: "python", code: `import uncoil
from agents import Agent, function_tool

@function_tool
@uncoil.observe(type="tool")
def lookup_order(order_id: str) -> str:
    """Look up an order by id."""
    return fetch_order(order_id)

agent = Agent(name="Support", instructions="Use tools.", model="${GUIDE_MODELS.openai}", tools=[lookup_order])`, time: "1 min" },
      verify("Your agent run"),
    ],
    notes: [
      { title: "Tools that take a context", body: "observe records every argument, so a tool with a RunContextWrapper argument records your context object too. If that object holds anything private, use @uncoil.observe(type=\"tool\", capture_input=False): the step keeps its output, time and errors without the arguments." },
      { title: "Runs next to OpenAI's own traces", body: "The Agents SDK keeps its own tracing. Uncoil records alongside it, so you keep both and do not have to switch anything off." },
      { title: "Other model providers", body: "If you point the Agents SDK at another provider through an OpenAI-style client, calls go through the OpenAI library and are recorded under the model name you send." },
    ],
    troubleshooting: [
      {
        error: "agents.exceptions.MaxTurnsExceeded: Max turns (10) exceeded",
        cause: "One Runner call took more than max_turns model turns, which is 10 unless you set it. The agent keeps calling tools, or two agents keep handing the task back and forth, and never writes a final answer.",
        fix: "Find the turn where the agent should have stopped: a tool result it did not accept, or instructions that never tell it when it is done. Raise max_turns only for tasks that really need more turns, and catch the error so the user gets an answer.",
        language: "python",
        code: `from agents import Runner
from agents.exceptions import MaxTurnsExceeded

try:
    result = await Runner.run(agent, message, max_turns=20)
except MaxTurnsExceeded:
    # The agent did not finish. Answer with a fallback instead of an error page.
    ...`,
        inUncoil: "Every model call and function tool call of the run is a step in order, so a repeating call or a handoff ping-pong is easy to see. The run's tokens and cost show what the extra turns spent.",
      },
      {
        error: "agents.exceptions.ModelBehaviorError: Tool lookup_order not found in agent Billing",
        cause: "The model asked for a tool the current agent does not have. It often happens right after a handoff: the new agent sees earlier tool calls in the conversation and tries to call the same tool.",
        fix: "Give the receiving agent the tools it needs, or tell it in its instructions which tools it has. If the earlier calls confuse it, filter them out of the handoff with an input filter.",
        inUncoil: "The run ends with this error. The model call just before it shows the tool name it asked for and the instructions of the agent that asked.",
      },
    ],
    doc: "python",
    faq: [
      { q: "Do I lose OpenAI's own trace viewer?", a: "No. Uncoil records alongside it, so you keep both." },
      { q: "Can I turn off OpenAI's trace export and keep tracing in Uncoil?", a: "Yes. Call set_tracing_disabled(True) from the agents package, or set OPENAI_AGENTS_DISABLE_TRACING=1, and the SDK stops sending traces to OpenAI. Uncoil keeps recording, because it traces the model calls through uncoil.init(), not through the SDK's trace exporter." },
      { q: "Will I see handoffs between agents?", a: "Yes. Each agent's model calls are steps in the same run, in the order they happened, so you can follow the handoff from one agent to the next." },
      { q: "Does tracing change my agent's answers?", a: "No. The SDK records a copy of each call, and your prompts and answers are not changed. In SDK versions before 0.9.0, streamed OpenAI chat calls get one extra last chunk with the token counts and an empty choices list. If Uncoil is unreachable, your agent keeps running." },
      { q: "Do I need to rewrite my agents?", a: "No. init() and one decorator are enough. Agents, instructions and tools stay as they are." },
      { q: "Is personal data in prompts sent to Uncoil?", a: "The SDK masks emails, card numbers and common phone formats in prompts and answers before it sends anything, unless you switch that off. It matches patterns, so treat it as a safety net and not a guarantee." },
    ],
  },
] as const;

export const integrationPages: readonly IntegrationPage[] = [...coreIntegrationPages, ...integrationGuides];

/** Setup pages earn a place in search once they carry their own error fixes; the rest are near-identical templates. */
export function isIndexedIntegration(page: IntegrationPage): boolean {
  return (page.troubleshooting?.length ?? 0) > 0;
}

/** Formats an ISO `YYYY-MM-DD` date as "November 2026". */
export function formatLastChecked(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${months[m - 1]} ${y}`;
}
