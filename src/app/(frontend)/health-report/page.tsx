import { pageMetadata, breadcrumbJsonLd, faqJsonLd, jsonLdString, productJsonLd } from "@/lib/seo";
import { FAQS } from "@/components/marketing/health-report/data";
import { HealthReportPage as Page } from "@/components/marketing/health-report/health-report-page";
import { HEALTH_REPORT_PRICE_USD } from "@/lib/health-report";

export const metadata = pageMetadata({
  title: "Agent health report",
  description: `Send us a week of your agent's runs. Get back what it costs, where it breaks and which steps are slow, with fixes ranked by money saved. One price: $${HEALTH_REPORT_PRICE_USD}.`,
  path: "/health-report",
});

export default function HealthReportPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Agent health report", path: "/health-report" }]), productJsonLd({ name: "Agent health report", description: "A one-off report on the cost, errors and slow steps of an AI agent, built from a week of runs.", path: "/health-report" }), faqJsonLd([...FAQS])]) }} />
      <Page />
    </>
  );
}
