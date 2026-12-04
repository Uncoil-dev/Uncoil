import { jsonLdString, pageBreadcrumbJsonLd, pageMetadata } from "@/lib/seo";
import { getStatusRegionSummary } from "@/lib/regions";
import { RegionalStatusBoard } from "@/components/status/regional-status-board";
import { PageHeader } from "@/components/marketing/page-header";
import { RegionTowerScene } from "@/components/marketing/reference/scenes";
import { CoverageGap, ProbeAnatomy, ReportIncident } from "@/components/status/status-sections";
import { HeaderAction, StatStrip } from "@/components/marketing/company/blocks";

export const metadata = pageMetadata({ title: "Uncoil status: live EU check and incident reports", description: "A live health check for the Uncoil EU cloud, run from your browser, plus how to report incidents. Automated uptime history is not public yet.", path: "/status" });

export default function StatusPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(pageBreadcrumbJsonLd("Status", "/status")) }} />
      <PageHeader
        eyebrow="Public operations channel / Beta"
        title="Status, earned by evidence."
        lede="A direct view of the surfaces needed to ingest, inspect and act on agent telemetry. Automated uptime history is not public yet, so support stays the honest source of truth."
        image="/images/company/status-pulse.png"
        scene={<RegionTowerScene />}
      >
        <HeaderAction href="mailto:hello@uncoil.dev?subject=Service%20incident">Report an incident</HeaderAction>
        <HeaderAction href="/security" kind="secondary">How we handle incidents</HeaderAction>
      </PageHeader>
      <StatStrip stats={[...getStatusRegionSummary(),["Manual","Review until monitors land"],["Human","Reply to every report"]]} />

      <RegionalStatusBoard />

      <ProbeAnatomy />
      <CoverageGap />
      <ReportIncident />
    </div>
  );
}
