import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { pageMetadata, breadcrumbJsonLd, faqJsonLd, jsonLdString } from "@/lib/seo";
import { comparisons, type Faq } from "@/lib/seo-pages";
import { PageHeader } from "@/components/marketing/page-header";
import { ShelfScene } from "@/components/marketing/directory/scenes";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { Options, Questions, Trial } from "@/components/marketing/best-tools/best-tools-sections";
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

      <Questions />
      <Options />
      <Trial />
      <section className="border-t-2 border-[#eceae3]/20 bg-[#090909] px-5 pb-16 pt-8 text-[#eceae3] md:px-10 md:pb-20 md:pt-10">
        <div className="mx-auto w-full max-w-[1280px]">
          <p className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60"><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />Questions</p>
          <h2 className="mt-8 max-w-4xl font-pixel text-[clamp(2.6rem,5.8vw,5.75rem)] leading-[0.9] tracking-[-0.07em] md:mt-10">Quick answers.</h2>
          <div className="mt-8 md:mt-12"><FaqList items={faq} dark /></div>
          <p className="mt-10 text-sm text-[#eceae3]/60">Next: <Link className="underline underline-offset-4" href="/blog/ai-agent-observability-complete-guide">the AI agent observability guide</Link>, <Link className="underline underline-offset-4" href="/integrations/opentelemetry">send OpenTelemetry traces</Link>, <Link className="underline underline-offset-4" href="/pricing">pricing</Link>.</p>
        </div>
      </section>
    </div>
  );
}
