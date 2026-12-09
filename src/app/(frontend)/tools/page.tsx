import { breadcrumbJsonLd, jsonLdString, pageMetadata, SITE_URL } from "@/lib/seo";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { OnceVsAlways, ToolFacts, ToolLetter, ToolsHero } from "@/components/marketing/tools/tools-hub";
import { toolPath, tools } from "@/lib/tools/registry";

const path = "/tools";
const INK = { backgroundColor: "#090909" };

export const metadata = pageMetadata({
  title: "Free tools for AI agent builders",
  description: "Free tools for AI agent builders: check agent logs, count tokens, compare model prices, estimate costs, fix broken LLM JSON and see if an AI API is down.",
  path,
});

export default function ToolsIndex() {
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Free tools", path }]),
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Free tools for AI agent builders",
      itemListElement: tools.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, url: `${SITE_URL}${toolPath(t.slug)}` })),
    },
  ];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <PaperGround marks="toolsShelf">
        <ToolsHero />
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="dissolve" seed={5} />
      <ToolFacts />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={9} />
      <PaperGround marks="toolsOnce">
        <OnceVsAlways />
      </PaperGround>
      <PaperGround marks="toolsMail">
        <ToolLetter source="tools-index" />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={4} />
    </div>
  );
}
