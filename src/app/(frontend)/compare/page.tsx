import { appHref } from "@/lib/app-links";
import { pageMetadata, breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { comparisons } from "@/lib/seo-pages";
import Link from "next/link";
import { Alongside, Checks, CompareTop, Cost, INK, PAPER, Tools, TraceRun } from "@/components/marketing/compare/compare-sections";
import { Closing } from "@/components/marketing/home/closing";
import { GRID, GRID_RICH, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { primary } from "@/components/marketing/home/ui";

export const metadata = pageMetadata({
  title: "Uncoil alternatives and comparisons",
  description: "Compare Uncoil with Langfuse, LangSmith, Helicone, Arize Phoenix, Braintrust, Opik, AgentOps, Logfire and Datadog for agent observability and evaluation.",
  path: "/compare",
});

export default function ComparePage() {
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Compare", path: "/compare" }]),
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Uncoil comparisons",
      itemListElement: comparisons.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: `https://www.uncoil.dev/compare/${c.slug}`, name: `Uncoil vs ${c.name}` })),
    },
  ];
  return (
    <>
      <div className="overflow-x-clip bg-[#eceae3]">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
        <CompareTop
          title="Uncoil vs the rest"
          lede="Plain comparisons with the other tools teams look at, including the cases where they are the better pick."
          actions={
            <>
              <a href={appHref("/demo/project")} className={primary("cream")}>See Uncoil live</a>
              <Link href="/best-llm-observability-tools" className="inline-flex min-h-11 items-center px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 hover:text-[#090909]">Best tools list</Link>
            </>
          }
        >
          <Tools />
        </CompareTop>
        <SeamBand from={PAPER} to={INK} kind="dissolve" seed={3} />
        <TraceRun />
        <SeamBand from={INK} to={GRID} kind="stairs" seed={2} />
        <PaperGround marks="versus">
          <Checks />
        </PaperGround>
        <SeamBand from={GRID} to={INK} kind="scan" seed={4} />
        <Cost />
        <SeamBand from={INK} to={GRID} kind="stairs" seed={6} />
        <PaperGround marks="moves" rich>
          <Alongside />
        </PaperGround>
        <SeamBand from={GRID_RICH} to={INK_GRID} kind="dissolve" seed={5} />
        <Closing />
      </div>
    </>
  );
}
