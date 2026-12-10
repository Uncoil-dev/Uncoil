import { breadcrumbJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { StartupsHero } from "@/components/marketing/startups/startups-hero";
import { StartupsPlans } from "@/components/marketing/startups/startups-plans";
import { StartupsPrograms } from "@/components/marketing/startups/startups-programs";
import { StartupsSteps } from "@/components/marketing/startups/startups-steps";
import { StartupsClosing } from "@/components/marketing/startups/startups-closing";
import { MARKS } from "@/components/marketing/startups/startups-marks";

export const metadata = pageMetadata({
  title: "Uncoil for startups, students and open source",
  description: "Discounted Uncoil plans for early-stage startups, students and educators, and open-source projects that run AI agents.",
  path: "/startups",
});

const INK = { backgroundColor: "#090909" };

/**
 * The startups page, built from the homepage's parts. Each section answers one question: do I
 * qualify and what do I get, is it a cut-down plan, which program fits, how do I claim it, and
 * can I start now.
 */
export default function StartupsPage() {
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Startups", path: "/startups" }])) }} />
      <StartupsHero />
      <PaperGround marks={MARKS.fullPlan}>
        <StartupsPlans />
      </PaperGround>
      <PaperGround marks={MARKS.programs}>
        <StartupsPrograms />
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="stairs" seed={3} />
      <StartupsSteps />
      <SeamBand from={INK} to={GRID} kind="dissolve" seed={7} />
      <PaperGround marks={MARKS.startNow}>
        <StartupsClosing />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={4} />
    </div>
  );
}
