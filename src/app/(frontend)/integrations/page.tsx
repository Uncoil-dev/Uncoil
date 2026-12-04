import { integrationPages } from "@/lib/seo-pages";
import { pageMetadata, breadcrumbJsonLd, faqJsonLd, itemListJsonLd, jsonLdString } from "@/lib/seo";
import { PageHeader } from "@/components/marketing/page-header";
import { PlugBoardScene } from "@/components/marketing/reference/scenes";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { integrations } from "@/lib/integrations-list";
import { AdapterSection, CodeSection, GuideSection, IntegrationQuestions, integrationFaqs } from "@/components/marketing/integrations/integrations-body";

export const metadata = pageMetadata({ title: "AI agent integrations: trace OpenAI, LangChain, OTel", description: "Trace OpenAI, Anthropic, LangChain, LangGraph, CrewAI, LlamaIndex, AutoGen, Vercel AI SDK and OpenTelemetry agents in Uncoil, plus Slack alerts.", path: "/integrations" });

export default function IntegrationsPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <PageHeader
        eyebrow={`Connection map / ${integrations.length} adapters`}
        title="Bring your stack. Keep the standard."
        lede="Providers, frameworks, runtimes and alert channels all converge on one OpenTelemetry ingest surface."
        image="/images/company/integrations-hub.png"
        scene={<PlugBoardScene />}
      >
        <HeaderAction href="/docs/api">Open the ingest reference</HeaderAction>
        <HeaderAction href="/docs" kind="secondary">Read the docs</HeaderAction>
      </PageHeader>
      <AdapterSection />
      <GuideSection />
      <CodeSection />
      <IntegrationQuestions />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Integrations", path: "/integrations" }]), itemListJsonLd("Uncoil integrations", integrationPages.map((o) => ({ name: o.name, path: `/integrations/${o.slug}` }))), faqJsonLd(integrationFaqs.map(({ q, a }) => ({ q, a })))]) }} />
    </div>
  );
}
