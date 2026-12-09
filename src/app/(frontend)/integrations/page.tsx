import { integrationPages } from "@/lib/seo-pages";
import { pageMetadata, breadcrumbJsonLd, faqJsonLd, itemListJsonLd, jsonLdString } from "@/lib/seo";
import { IntegrationsBody } from "@/components/marketing/integrations/integrations-body";
import { integrationFaqs } from "@/components/marketing/integrations/faqs";
import { TILES } from "@/components/marketing/integrations/tiles";

export const metadata = pageMetadata({ title: "AI agent integrations: trace OpenAI, LangChain, OTel", description: "Trace OpenAI, Anthropic, LangChain, LangGraph, CrewAI, LlamaIndex, AutoGen, Vercel AI SDK and OpenTelemetry agents in Uncoil, plus Slack alerts.", path: "/integrations" });

export default function IntegrationsPage() {
  return (
    <>
      <IntegrationsBody tiles={TILES} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Integrations", path: "/integrations" }]), itemListJsonLd("Uncoil integrations", integrationPages.map((o) => ({ name: o.name, path: `/integrations/${o.slug}` }))), faqJsonLd(integrationFaqs.map(({ q, a }) => ({ q, a })))]) }} />
    </>
  );
}
