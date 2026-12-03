import type { Metadata } from "next";
import { jsonLdString, pageMetadata, productJsonLd } from "@/lib/seo";
import { notFound } from "next/navigation";
import { FeaturePage } from "@/components/marketing/feature/feature-page";
import { isProductFeatureSlug, productFeatureSlugs, type ProductFeatureSlug } from "@/lib/product-features";

type FaqItem = { q: string; a: string };
/** What the route itself needs for a feature: its metadata, its FAQ and the two features to read next. The page's copy lives with the page. */
type FeaturePageMeta = {
  title: string;
  description: string;
  related: readonly [ProductFeatureSlug, ProductFeatureSlug];
  faq: readonly [FaqItem, FaqItem, FaqItem, FaqItem, FaqItem];
};

const productFeatures = {
  "trace-viewer": {
    title: "Trace Viewer",
    description: "Follow an agent request from its root span through model calls, tools, retries, and the final output, with timing, cost, payloads, and quality evidence.",
    related: ["evaluation-engine", "failures"],
    faq: [
      { q: "What is a trace viewer for AI agents?", a: "A trace viewer is a tool that shows every step an AI agent took to produce a result, including model calls, tool calls, retries, timing, and cost, arranged in the order they executed." },
      { q: "How do I debug a failing AI agent run?", a: "Open the trace for the affected run, jump to the first error or divergent span, and inspect the payloads and timing around it to find where execution departed from expected behavior." },
      { q: "What is a span in LLM tracing?", a: "A span is a single recorded operation inside a trace, such as one model call or one tool call, with its own timing, inputs, outputs, and status." },
      { q: "Can I see nested tool calls inside an agent trace?", a: "Yes. Trace Viewer shows parent and child spans as a timeline or graph so nested tool calls, retries, and parallel branches stay visible inside the parent run." },
      { q: "Does trace viewing replace application logs?", a: "No, it complements them. Trace Viewer keeps timing, cost, payloads, and quality evidence attached to the specific run, which raw logs alone do not correlate." },
    ],
  },
  "cost-dashboard": {
    title: "Cost Dashboard",
    description: "Break agent cost down by day, run, model, and tool. Separate ordinary execution from retry and fallback overhead, then open the traces behind a cost jump.",
    related: ["runtime-control", "llm-calls"],
    faq: [
      { q: "How do I track LLM API costs?", a: "Track LLM API costs by attaching cost data to each model and tool call at the trace level, then aggregating by day, model, and run so spend can be traced back to its source." },
      { q: "Why are my LLM costs so high?", a: "The most common causes are expensive default models, unnecessary retries or fallback chains, and tool calls that run more often than the workflow requires. A cost dashboard broken down by model and tool ranks these contributors." },
      { q: "How do I reduce OpenAI API costs?", a: "Compare cost by model and route lower-stakes calls to cheaper models, cap retries with runtime policy, and confirm expensive changes against real trace evidence before rolling them out broadly." },
      { q: "What is the difference between primary cost and retry cost?", a: "Primary cost is the spend from the intended execution path. Retry and fallback cost is the additional spend from recovery behavior, and separating the two shows how much resilience policy is actually costing." },
      { q: "Can I compare AI agent costs by model?", a: "Yes. Cost Dashboard breaks down calls, latency, and total spend by model so you can identify which model choices or routing decisions are driving the bill." },
    ],
  },
  "tool-calls": {
    title: "Tool Calls",
    description: "See which tool was called, the arguments it received, what it returned, how long it took, and whether it failed, tied to the step that chose it.",
    related: ["trace-viewer", "failures"],
    faq: [
      { q: "What is a tool call in an LLM agent?", a: "A tool call is an action an agent takes outside the model itself, such as a search, database query, browser action, or API request, recorded with its arguments, result, timing, and status." },
      { q: "How do I monitor tool calls in production?", a: "Record every tool call's arguments, result, latency, and failure state alongside the trace that selected it, then aggregate by tool name to find noisy or failing integrations." },
      { q: "Why does my agent keep failing tool calls?", a: "Tool call failures usually come from either a reasoning failure, where the agent chose the wrong tool or bad arguments, or an integration failure, where the tool itself errored or timed out. Inspecting the call alongside the reasoning span that selected it shows which one occurred." },
      { q: "How do I know if an agent picked the wrong tool?", a: "Open the trace, find the model span that made the selection, and compare it against the arguments and result of the tool call it produced." },
      { q: "Can I aggregate tool usage across an agent?", a: "Yes. Per-tool summaries aggregate calls, cost, and latency by tool name to surface which integrations are slow or expensive, and failed calls are flagged on the spans themselves." },
    ],
  },
  "llm-calls": {
    title: "LLM Calls",
    description: "Capture model, inputs, outputs, tokens, cost, latency, and time to first token for every generation. Compare calls in context, not just the final response.",
    related: ["cost-dashboard", "evaluation-engine"],
    faq: [
      { q: "What is an LLM call trace?", a: "An LLM call trace records the model used, its input and output, token counts, cost, latency, and time to first token for a single model generation inside an agent run." },
      { q: "What is time to first token (TTFT)?", a: "TTFT is the delay between sending a request to a model and receiving the first streamed token back. It is tracked separately from total latency because it determines perceived responsiveness." },
      { q: "How do I compare models for an AI agent?", a: "Compare models on the same trace metadata: token mix, latency, TTFT, cost, and quality, ideally over a versioned dataset with repeatable evaluators before promoting a change." },
      { q: "How do I know which model call caused a bad response?", a: "Open the trace and select the model span responsible for the decision, then inspect its payload, token mix, and downstream effects together." },
      { q: "Does token counting include both input and output tokens?", a: "Yes. Input and output token counts are recorded per generation and aggregated into the run total so cost and context usage stay accountable." },
    ],
  },
  failures: {
    title: "Failure Analysis",
    description: "Surface failed runs, error spans, retry storms, latency breaches, and fallback outcomes. Connect alerts to the trace evidence needed for triage.",
    related: ["trace-viewer", "runtime-control"],
    faq: [
      { q: "Why did my AI agent run fail?", a: "Check the failed run's trace for the first error-bearing span, then look at retry count, latency thresholds, and fallback outcomes around it to find the operation that broke the expected path." },
      { q: "How do I detect retry storms in an AI agent?", a: "Retry storms show up as a high retry count on the same operation within a short window. Recording retry count and orchestration metadata per span makes them visible before they exhaust a fallback chain." },
      { q: "What is the difference between a stall and a hard failure?", a: "A stall shows high latency or a long time to first token without an error. A hard failure produces an explicit error span. Comparing duration against threshold evidence distinguishes the two." },
      { q: "Can I get alerted when an AI agent fails?", a: "Yes. Configured project alerts can route failure and threshold breaches to a validated Slack webhook so responders reach the relevant trace evidence directly." },
      { q: "How do I reduce recurring AI agent failures?", a: "After fixing the immediate cause, add the corrected case to an evaluation dataset or runtime policy so the same failure mode is caught before the next release." },
    ],
  },
  reports: {
    title: "Project Reports",
    description: "Create a print-friendly project summary covering run volume, spend, failures, model and tool usage, and alert activity, from the telemetry engineers inspect.",
    related: ["cost-dashboard", "failures"],
    faq: [
      { q: "What should an AI agent operating report include?", a: "A useful report includes run volume, spend, failure counts, model and tool usage breakdowns, and alert activity for a defined time window, grounded in the same telemetry engineers inspect." },
      { q: "Can I export an AI agent report as a PDF?", a: "Yes. Project Reports use a purpose-built print layout so the browser print flow produces a clean PDF or physical review packet." },
      { q: "How often should agent reports be reviewed?", a: "Most teams review reports on a release or weekly cadence, matching the report window to the review meeting it supports." },
      { q: "Who typically uses project reports instead of the dashboard?", a: "Engineering leads, product owners, and stakeholders who need a stable operating summary without navigating live dashboards or exporting raw traces themselves." },
      { q: "Does a project report replace live monitoring?", a: "No. It summarizes a defined window for review purposes; live monitoring and alerting still cover real-time detection." },
    ],
  },
  "runtime-control": {
    title: "Runtime Control",
    description: "Configure per-run and daily cost ceilings, latency budgets, ordered model fallbacks, and retry behavior. Start in observe mode, then enforce.",
    related: ["cost-dashboard", "failures"],
    faq: [
      { q: "What is runtime control for AI agents?", a: "Runtime control lets teams set explicit execution policy, such as cost ceilings, latency budgets, model fallback chains, and retry behavior, instead of hardcoding those limits into application code." },
      { q: "What is observe mode versus enforce mode?", a: "Observe mode applies your retry policy and fallback chain and records each attempt in the trace, but it does not stop calls at a cost ceiling or abort them at the latency budget. Enforce mode applies those limits too, so switch to it once the recorded numbers look right." },
      { q: "How do I set a cost ceiling for an AI agent?", a: "Define a positive per-run and daily spend limit based on baseline traces, run it in observe mode first, then enable enforcement once the limit reflects real production behavior." },
      { q: "What is a model fallback chain?", a: "A fallback chain is an ordered list of model identifiers used for recovery when a primary model call fails or times out, rather than relying on implicit provider behavior." },
      { q: "How do I set a retry policy for LLM calls?", a: "Configure attempt count, initial backoff, backoff multiplier, and which error classes are retryable, then monitor retry and fallback cost after enabling the policy." },
    ],
  },
  "evaluation-engine": {
    title: "Evaluation Engine",
    description: "Build versioned datasets, set deterministic or model-based evaluators, run offline suites, score live traces, route failures to review, and watch thresholds.",
    related: ["lifecycle", "trace-viewer"],
    faq: [
      { q: "What is AI agent evaluation?", a: "AI agent evaluation is the practice of running versioned datasets through deterministic or model-based evaluators to score agent behavior repeatably, instead of relying on subjective spot checks." },
      { q: "What is the difference between offline and online evaluation?", a: "Offline evaluation runs a suite of evaluators over a fixed dataset before release. Online evaluation attaches live scores to production traces or spans using the same evaluator versions." },
      { q: "What is a code evaluator versus a model-based evaluator?", a: "A code evaluator applies a deterministic check, such as a schema or string match. A model-based evaluator uses another model as a judge and returns a numeric, boolean, categorical, or text result with an explanation." },
      { q: "How do I build a dataset for agent evaluation?", a: "Collect representative inputs, expected outputs, metadata, and selected production traces into a versioned dataset that reflects the product behavior or risk being tested." },
      { q: "Can I monitor evaluation scores in production?", a: "Yes. Sampled live traffic and human or user feedback can be scored continuously, with alerts triggered when a score distribution crosses a defined threshold." },
    ],
  },
  lifecycle: {
    title: "AI Engineering Lifecycle",
    description: "Move from traces and sessions to datasets, prompts, experiments, review, and release monitoring without rebuilding context at each stage.",
    related: ["evaluation-engine", "trace-viewer"],
    faq: [
      { q: "What is the AI engineering lifecycle?", a: "The AI engineering lifecycle is the loop from observing production traces, to curating datasets, to running experiments, to releasing and monitoring, so that production evidence directly informs the next change." },
      { q: "What is LLM observability?", a: "LLM observability is the practice of recording traces, sessions, model and tool spans, cost, latency, errors, and feedback for AI applications so their behavior can be inspected and debugged like any other production system." },
      { q: "How does a production trace become a test case?", a: "A representative trace or user signal is promoted into a versioned dataset with an expected outcome, which then becomes a repeatable check for future prompt, model, or workflow changes." },
      { q: "Why keep release context connected to live traces?", a: "Connecting release context to live traces lets a team compare deployed behavior directly against evaluated expectations, closing the loop between what was tested and what shipped." },
      { q: "Who uses an AI engineering lifecycle platform?", a: "AI product teams that need to coordinate debugging, prompt iteration, evaluation, experimentation, and release monitoring without rebuilding context at every stage." },
    ],
  },
} as const satisfies Record<ProductFeatureSlug, FeaturePageMeta>;

type Feature = keyof typeof productFeatures;

export function generateStaticParams() {
  return productFeatureSlugs.map((feature) => ({ feature }));
}

export async function generateMetadata({ params }: { params: Promise<{ feature: string }> }): Promise<Metadata> {
  const { feature } = await params;
  const page = isProductFeatureSlug(feature) ? productFeatures[feature as Feature] : undefined;
  const seoTitles: Record<Feature, string> = {
    "trace-viewer": "AI agent trace viewer: spans, tool calls and cost",
    "cost-dashboard": "LLM cost tracking for AI agents, per run and model",
    "tool-calls": "Tool call tracing: arguments, results and errors",
    "llm-calls": "LLM call tracing: tokens, latency and cost per call",
    failures: "AI agent failure analysis: errors, retries, fallbacks",
    reports: "AI agent usage reports: runs, spend and failures",
    "runtime-control": "Runtime control for AI agents: cost caps and fallbacks",
    "evaluation-engine": "AI agent evaluation: datasets, evaluators and gates",
    lifecycle: "AI engineering lifecycle: from trace to release",
  };
  return page ? pageMetadata({ title: seoTitles[feature as Feature], description: page.description, path: `/product/${feature}` }) : { title: "Product" };
}

function ProductBreadcrumb({ title, slug }: { title: string; slug: string }) {
  const data = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Uncoil", item: "https://www.uncoil.dev/" },
      { "@type": "ListItem", position: 2, name: title, item: `https://www.uncoil.dev/product/${slug}` },
    ],
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

function ProductSchema({ title, description, slug }: { title: string; description: string; slug: string }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(productJsonLd({ name: `Uncoil ${title}`, description, path: `/product/${slug}` })) }} />;
}

function ProductFaqSchema({ faq }: { faq: FeaturePageMeta["faq"] }) {
  const data = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export default async function ProductFeaturePage({ params }: { params: Promise<{ feature: string }> }) {
  const { feature } = await params;
  if (!isProductFeatureSlug(feature)) notFound();
  const page = productFeatures[feature];
  return (
    <main>
      <ProductBreadcrumb title={page.title} slug={feature} />
      <ProductSchema title={page.title} description={page.description} slug={feature} />
      <ProductFaqSchema faq={page.faq} />
      <FeaturePage slug={feature} faq={page.faq} related={page.related} />
    </main>
  );
}
