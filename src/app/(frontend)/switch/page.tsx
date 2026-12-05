import { appHref } from "@/lib/app-links";
import { pageMetadata, breadcrumbJsonLd, faqJsonLd, jsonLdString } from "@/lib/seo";
import { switchFaq as faq } from "@/lib/seo-pages";
import { PageHeader } from "@/components/marketing/page-header";
import { CartScene } from "@/components/marketing/growth/scenes";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { moveGuides } from "@/components/marketing/switch/switch-guides";
import { SwitchTimeline } from "@/components/marketing/switch/switch-timeline";
import { SwitchCode } from "@/components/marketing/switch/switch-code";
import { SwitchTools } from "@/components/marketing/switch/switch-tools";
import { FaqList } from "@/components/marketing/company/faq-list";

export const metadata = pageMetadata({
  title: "Switch to Uncoil: move from Langfuse, LangSmith or Helicone",
  description: "A step-by-step guide to moving AI agent tracing to Uncoil from Langfuse, LangSmith, Helicone or plain OpenTelemetry. Run both, then switch off the old one.",
  path: "/switch",
});

export default function SwitchPage() {
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Switch to Uncoil", path: "/switch" }]),
    faqJsonLd(faq),
  ];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <PageHeader eyebrow="Switch" title="Switch to Uncoil." lede="Already tracing your agents somewhere else? Move in an afternoon. Run both tools side by side, then turn the old one off." scene={<CartScene />}>
        <HeaderAction href={appHref("/sign-up")}>Start free</HeaderAction>
        <HeaderAction href="/tools/ai-observability-cost-calculator" kind="secondary">Compare your bill</HeaderAction>
      </PageHeader>

      <SwitchTimeline />
      <SwitchCode />
      <SwitchTools guides={moveGuides()} />
      <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="sw-faq">
        <div className="mx-auto w-full max-w-[1360px] px-5 md:px-10">
          <p className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.16em]"><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />Before you move</p>
          <h2 id="sw-faq" className="mt-6 max-w-3xl font-pixel text-[clamp(2.6rem,5.8vw,5.75rem)] normal-case leading-[0.9] tracking-[-0.07em] text-balance">Questions people ask first.</h2>
          <div className="mt-12"><FaqList items={faq} dark /></div>
        </div>
      </section>
    </div>
  );
}
