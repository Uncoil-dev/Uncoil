import { appHref } from "@/lib/app-links";
import { pageMetadata, breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { comparisons } from "@/lib/seo-pages";
import { PageHeader } from "@/components/marketing/page-header";
import { TracksScene } from "@/components/marketing/directory/scenes";
import { Alongside, Checks, Cost, Tools } from "@/components/marketing/compare/compare-sections";
import { HeaderAction } from "@/components/marketing/company/blocks";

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
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <PageHeader eyebrow="Compare / alternatives" title="Uncoil vs the rest." lede="Plain comparisons with the other tools teams look at, including the cases where they are the better pick." scene={<TracksScene />}>
        <HeaderAction href={appHref("/demo/project")}>See Uncoil live</HeaderAction>
        <HeaderAction href="/pricing" kind="secondary">Pricing</HeaderAction>
        <HeaderAction href="/tools/ai-observability-cost-calculator" kind="secondary">Compare your bill</HeaderAction>
        <HeaderAction href="/switch" kind="secondary">Switch to Uncoil</HeaderAction>
        <HeaderAction href="/best-llm-observability-tools" kind="secondary">Best tools list</HeaderAction>
      </PageHeader>
      <Tools />
      <Checks />
      <Cost />
      <Alongside />
    </div>
  );
}
