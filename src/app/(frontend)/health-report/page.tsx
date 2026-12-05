import Link from "next/link";
import { pageMetadata, breadcrumbJsonLd, faqJsonLd, jsonLdString, productJsonLd } from "@/lib/seo";
import { PageHeader } from "@/components/marketing/page-header";
import { ReportCardScene } from "@/components/marketing/growth/scenes";
import { FAQS } from "@/components/marketing/health-report/data";
import { ReportPreview, ReportQuestions, Steps, WhatToSend, WhatWeKeep } from "@/components/marketing/health-report/sections";
import { BuyButton } from "@/components/health-report/buy-button";
import { HEALTH_REPORT_PRICE_USD } from "@/lib/health-report";

export const metadata = pageMetadata({
  title: "Agent health report",
  description: `Send us a week of your agent's runs. Get back what it costs, where it breaks and which steps are slow, with fixes ranked by money saved. One price: $${HEALTH_REPORT_PRICE_USD}.`,
  path: "/health-report",
});

export default function HealthReportPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Agent health report", path: "/health-report" }]), productJsonLd({ name: "Agent health report", description: "A one-off report on the cost, errors and slow steps of an AI agent, built from a week of runs.", path: "/health-report" }), faqJsonLd([...FAQS])]) }} />
      <PageHeader eyebrow="One-off report" title="Is your agent healthy? Find out." lede={`Send a week of runs. Get back what it costs, where it breaks and what is slow, with fixes ranked by money saved. $${HEALTH_REPORT_PRICE_USD}, once. No subscription, no account.`} scene={<ReportCardScene />}>
        <div className="mt-8 flex flex-wrap items-start gap-3">
          <BuyButton label={`Get my report · $${HEALTH_REPORT_PRICE_USD}`} />
          <Link href="/health-report/sample" className="inline-flex min-h-12 items-center border border-white/60 bg-black/70 px-6 py-4 font-mono text-[11px] uppercase tracking-[0.14em] text-white backdrop-blur-sm transition-colors hover:bg-white hover:text-black">See a sample report</Link>
        </div>
      </PageHeader>
      <ReportPreview />
      <Steps />
      <WhatToSend />
      <WhatWeKeep />
      <ReportQuestions />
    </div>
  );
}
