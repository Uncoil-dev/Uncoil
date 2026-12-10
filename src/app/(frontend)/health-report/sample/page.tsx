import { breadcrumbJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { ReportView } from "@/components/health-report/report-view";
import { BuyButton } from "@/components/health-report/buy-button";
import { buildHealthReport, HEALTH_REPORT_PRICE_USD } from "@/lib/health-report";
import { sampleSpans } from "@/lib/health-report-sample";
import { GRID_RICH, INK_GRID } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";

export const metadata = pageMetadata({
  title: "Sample agent health report",
  description: "A real-looking agent health report built from made-up data: cost, errors, slow steps and ranked fixes. See what you get before you buy.",
  path: "/health-report/sample",
});

const sample = buildHealthReport(sampleSpans(), { now: new Date("2026-11-16T00:00:00Z") });

export default function SampleReportPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Health report", path: "/health-report" }, { name: "Sample report", path: "/health-report/sample" }])) }} />
      <ReportView report={sample} sample />
      <div className="print:hidden">
        <SeamBand from={GRID_RICH} to={INK_GRID} kind="dissolve" seed={9} />
        <section className="px-5 pb-20 pt-10 text-[#eceae3] md:px-10 md:pb-24" style={INK_GRID}>
          <div className="mx-auto flex max-w-[1100px] flex-col gap-8 md:flex-row md:items-end md:justify-between">
            <h2 className="max-w-[14ch] font-pixel normal-case text-[clamp(2.4rem,5vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">Get this for your own agents<span className="text-[#f4d44d]">.</span></h2>
            <BuyButton label={`Get my report · $${HEALTH_REPORT_PRICE_USD}`} />
          </div>
        </section>
      </div>
    </>
  );
}
