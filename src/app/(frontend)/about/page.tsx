import { pageMetadata, breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { BRAND_PROFILES, ORG_ID, ORG_PROFILES } from "@/lib/about";
import { GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { AboutHero } from "@/components/marketing/about/about-hero";
import { AboutWhy } from "@/components/marketing/about/about-why";
import { AboutFacts } from "@/components/marketing/about/about-facts";
import { AboutRules } from "@/components/marketing/about/about-rules";
import { AboutTimeline } from "@/components/marketing/about/about-timeline";
import { AboutClosing } from "@/components/marketing/about/about-closing";

export const metadata = pageMetadata({
  title: "About us",
  description: "Uncoil at uncoil.dev is an observability and evaluation platform for AI agents: traces, tool calls, cost, alerts and release checks. Find our SDKs and docs.",
  path: "/about",
});

const INK = { backgroundColor: "#090909" };

/**
 * About Uncoil, built from the homepage's parts. Each section answers one question: who is behind
 * it, why it exists, how real it is, what decides what gets built, what has shipped, and how to
 * reach the person who builds it.
 */
export default function AboutPage() {
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "About", path: "/about" }]),
    { "@context": "https://schema.org", "@type": "AboutPage", name: "About Uncoil", url: "https://www.uncoil.dev/about", about: { "@type": "Organization", "@id": ORG_ID, name: "Uncoil", url: "https://www.uncoil.dev/", sameAs: BRAND_PROFILES } },
  ];
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <AboutHero />
      <PaperGround marks="aboutWhy">
        <AboutWhy />
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="dissolve" seed={3} />
      <AboutFacts />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={4} />
      <PaperGround marks="aboutRules">
        <AboutRules />
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="scan" seed={6} />
      <AboutTimeline />
      <AboutClosing profiles={ORG_PROFILES} />
    </div>
  );
}
