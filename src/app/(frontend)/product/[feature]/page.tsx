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
      { q: "Why does my agent keep failing tool calls?", a: "Tool call failures usually come from either a reasoning failure, where the agent chose the wrong tool or bad arguments, or an integration failure, where the tool itself errored or timed out. Each tool call in the trace shows its arguments, result, timing and status next to the model step that chose it, so you can tell which one happened." },
    ],
  },
  "cost-dashboard": {
    title: "Cost Dashboard",
    description: "Break agent cost down by day, run, model, and tool. Separate ordinary execution from retry and fallback overhead, then open the traces behind a cost jump.",
    related: ["runtime-control", "failures"],
    faq: [
      { q: "How do I track LLM API costs?", a: "Track LLM API costs by attaching cost data to each model and tool call at the trace level, then aggregating by day, model, and run so spend can be traced back to its source." },
      { q: "Why are my LLM costs so high?", a: "The most common causes are expensive default models, unnecessary retries or fallback chains, and tool calls that run more often than the workflow requires. A cost dashboard broken down by model and tool ranks these contributors." },
      { q: "How do I reduce OpenAI API costs?", a: "Compare cost by model and route lower-stakes calls to cheaper models, cap retries with runtime policy, and confirm expensive changes against real trace evidence before rolling them out broadly." },
      { q: "What is the difference between primary cost and retry cost?", a: "Primary cost is the spend from the intended execution path. Retry and fallback cost is the additional spend from recovery behavior, and separating the two shows how much resilience policy is actually costing." },
      { q: "Can I share a cost and failure summary as a PDF?", a: "Yes. The project report covers run volume, spend, failures, model and tool usage, and alert activity for a time window, with a print layout so the browser print flow gives a clean PDF." },
    ],
  },
  failures: {
    title: "Failure Analysis",
    description: "Uncoil surfaces failed runs, error spans, retry storms, latency breaches and fallback outcomes, and links each alert to the trace evidence for triage.",
    related: ["trace-viewer", "runtime-control"],
    faq: [
      { q: "Why did my AI agent run fail?", a: "Check the failed run's trace for the first error-bearing span, then look at retry count, latency thresholds, and fallback outcomes around it to find the operation that broke the expected path." },
      { q: "How do I detect retry storms in an AI agent?", a: "Retry storms show up as a high retry count on the same operation within a short window. Recording retry count and orchestration metadata per span makes them visible before they exhaust a fallback chain." },
      { q: "What is the difference between a stall and a hard failure?", a: "A stall shows high latency or a long time to first token without an error. A hard failure produces an explicit error span. Comparing duration against threshold evidence distinguishes the two." },
      { q: "Can I get alerted when an AI agent fails?", a: "Yes. Configured project alerts can route failure and threshold breaches to a validated Slack webhook so responders reach the relevant trace evidence directly." },
      { q: "How do I reduce recurring AI agent failures?", a: "After fixing the immediate cause, add the corrected case to an evaluation dataset or runtime policy so the same failure mode is caught before the next release." },
    ],
  },
  "runtime-control": {
    title: "Runtime Control",
    description: "Set per-run and daily cost ceilings, latency budgets, ordered model fallbacks and retry behavior in Uncoil. Start in observe mode, then enforce.",
    related: ["cost-dashboard", "failures"],
    faq: [
      { q: "What is runtime control for AI agents?", a: "Runtime control lets teams set explicit execution policy, such as cost ceilings, latency budgets, model fallback chains, and retry behavior, instead of hardcoding those limits into application code." },
      { q: "What is observe mode versus enforce mode?", a: "Observe mode applies your retry policy and fallback chain and records each attempt in the trace, but it does not stop calls at a cost ceiling or abort them at the latency budget. Enforce mode applies those limits too, so switch to it once the recorded numbers look right." },
      { q: "How do I set a cost ceiling for an AI agent?", a: "Define a positive per-run and daily spend limit based on baseline traces, run it in observe mode first, then enable enforcement once the limit reflects real production behavior. Pass a cost function with each call: the ceiling counts what it returns. Once spend reaches the ceiling, the next call is refused. Calls started at the same moment can all pass the check and go over it together. Only calls made through orchestrate() count: calls through the OpenAI and Anthropic wrappers skip these ceilings, and the Spend Guard can cover those inside a guarded run." },
      { q: "What is a model fallback chain?", a: "A fallback chain is an ordered list of model identifiers used for recovery when a primary model call fails or times out, rather than relying on implicit provider behavior." },
      { q: "How do I set a retry policy for LLM calls?", a: "Configure attempt count, initial backoff, backoff multiplier, and which error classes are retryable, then monitor retry and fallback cost after enabling the policy." },
    ],
  },
  "evaluation-engine": {
    title: "Evaluation Engine",
    description: "Build versioned datasets, set deterministic or model-based evaluators, run offline suites, score live traces, route failures to review, and watch thresholds.",
    related: ["trace-viewer", "failures"],
    faq: [
      { q: "What is AI agent evaluation?", a: "AI agent evaluation is the practice of running versioned datasets through deterministic or model-based evaluators to score agent behavior repeatably, instead of relying on subjective spot checks." },
      { q: "What is the difference between offline and online evaluation?", a: "Offline evaluation runs a suite of evaluators over a fixed dataset before release. Online evaluation attaches live scores to production traces or spans using the same evaluator versions." },
      { q: "What is a code evaluator versus a model-based evaluator?", a: "A code evaluator applies a deterministic check, such as a schema or string match. A model-based evaluator uses another model as a judge and returns a numeric, boolean, categorical, or text result with an explanation." },
      { q: "How does a production trace become a test case?", a: "Add a representative trace to a versioned dataset with its expected outcome. It then runs as a repeatable check on every later prompt, model, or workflow change." },
      { q: "Can I monitor evaluation scores in production?", a: "Yes. Sampled live traffic and human or user feedback can be scored continuously, with alerts triggered when a score distribution crosses a defined threshold." },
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
    failures: "AI agent failure analysis: errors, retries, fallbacks",
    "runtime-control": "Runtime control for AI agents: cost caps and fallbacks",
    "evaluation-engine": "AI agent evaluation: datasets, evaluators and gates",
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
    <div>
      <ProductBreadcrumb title={page.title} slug={feature} />
      <ProductSchema title={page.title} description={page.description} slug={feature} />
      <ProductFaqSchema faq={page.faq} />
      <FeaturePage slug={feature} faq={page.faq} related={page.related} />
    </div>
  );
}
