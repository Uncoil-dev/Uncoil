import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { pageMetadata, breadcrumbJsonLd, faqJsonLd, jsonLdString } from "@/lib/seo";
import { comparisons, type Faq } from "@/lib/seo-pages";
import { PageHeader } from "@/components/marketing/page-header";
import { ShelfScene } from "@/components/marketing/directory/scenes";
import { Decide, Options, Portable } from "@/components/marketing/directory/best-tools";
import { DarkBand, Eyebrow, HeaderAction, SectionTitle } from "@/components/marketing/company/blocks";
import { FaqList } from "@/components/marketing/company/faq-list";

export const metadata = pageMetadata({
  title: "Best LLM observability tools for AI agents",
  description: "How to choose an LLM and AI agent observability tool, with a plain comparison of Uncoil, Langfuse, LangSmith, Helicone, Arize Phoenix, Braintrust and Datadog.",
  path: "/best-llm-observability-tools",
});

const faq: readonly Faq[] = [
  { q: "What is LLM observability?", a: "LLM observability is recording the model calls, tool calls, cost, latency and errors of an AI application so its behavior can be inspected and debugged in production." },
  { q: "What is the difference between LLM observability and AI agent observability?", a: "Agent observability follows whole multi-step runs, including tool calls, retries and handoffs, instead of single model requests." },
  { q: "Do I need a dedicated tool or can I use general APM?", a: "General monitoring tools can show that a request was slow. A dedicated tool also shows prompts, tool calls, token cost and quality scores for each step." },
  { q: "Can I switch tools later?", a: "It is easier if you send traces over OpenTelemetry, because the instrumentation stays the same when the backend changes." },
  { q: "Is Uncoil the best choice?", a: "It depends on your needs. Uncoil fits teams that want managed tracing, cost, alerts and evaluation for agents, with an EU region. Other tools fit other needs, and each comparison page says when." },
];

export default function BestToolsPage() {
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Best LLM observability tools", path: "/best-llm-observability-tools" }]),
    faqJsonLd(faq),
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "LLM observability tools",
      itemListElement: [{ name: "Uncoil", url: "https://www.uncoil.dev" }, ...comparisons.map((c) => ({ name: c.name, url: `https://www.uncoil.dev/compare/${c.slug}` }))].map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.name, url: item.url })),
    },
  ];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <PageHeader eyebrow="Guide / Choosing a tool" title="Best LLM observability tools." lede="The best tool is the one that matches how you collect traces, what you need to see and where your data has to live. Here is how to choose, and who each option fits." scene={<ShelfScene />}>
        <HeaderAction href="/compare">Compare Uncoil</HeaderAction>
        <HeaderAction href={appHref("/sign-up")} kind="secondary">Start free</HeaderAction>
      </PageHeader>

      <Decide />
      <Options tools={comparisons} />
      <Portable />

      <DarkBand className="border-t-2 border-[#eceae3]">
        <Eyebrow>Questions</Eyebrow>
        <SectionTitle>Quick answers.</SectionTitle>
        <div className="mt-10"><FaqList items={faq} dark /></div>
        <p className="mt-10 text-sm text-white/60">Next: <Link className="underline" href="/blog/ai-agent-observability-complete-guide">the AI agent observability guide</Link>, <Link className="underline" href="/integrations/opentelemetry">send OpenTelemetry traces</Link>, <Link className="underline" href="/pricing">pricing</Link>.</p>
      </DarkBand>
    </div>
  );
}
