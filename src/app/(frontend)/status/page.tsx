import { jsonLdString, pageBreadcrumbJsonLd, pageMetadata } from "@/lib/seo";
import { PAPER as HERO_PAPER } from "@/components/marketing/home/hero";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { StatusHero } from "@/components/status/status-hero";
import { History, ProbePath, ReportClosing } from "@/components/status/status-sections";

export const metadata = pageMetadata({ title: "Uncoil status: live EU check and incident reports", description: "A live health check for the Uncoil EU cloud, run from your browser, plus how to report incidents. Automated uptime history is not public yet.", path: "/status" });

const INK = { backgroundColor: "#090909" };

/**
 * The status page, built from the homepage's parts: a light hero whose picture is the live check
 * itself, a dark diagram of what one check covers, the honest history sheet on paper, and a dark
 * close with the email to send when something looks wrong.
 */
export default function StatusPage() {
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(pageBreadcrumbJsonLd("Status", "/status")) }} />
      <StatusHero />
      <SeamBand from={HERO_PAPER} to={INK} kind="dissolve" seed={5} />
      <ProbePath />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={6} />
      <PaperGround marks="uptime">
        <History />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={7} />
      <ReportClosing />
    </div>
  );
}
