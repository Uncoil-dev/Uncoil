import { pageMetadata, breadcrumbJsonLd, faqJsonLd, jsonLdString } from "@/lib/seo";
import { comparisons } from "@/lib/seo-pages";
import { BestToolsBody, BestToolsTop, bestToolsFaq } from "@/components/marketing/directory/best-tools-body";
import { Closing } from "@/components/marketing/home/closing";

export const metadata = pageMetadata({
  title: "Best LLM observability tools (2026): free plans and prices",
  description: "Compare LLM observability and monitoring tools for AI agents: free plans, first paid prices and self-hosting for Uncoil, Langfuse, LangSmith, Helicone, Arize Phoenix, Braintrust, Opik and more.",
  path: "/best-llm-observability-tools",
});

export default function BestToolsPage() {
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Best LLM observability tools", path: "/best-llm-observability-tools" }]),
    faqJsonLd(bestToolsFaq),
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "LLM observability tools",
      itemListElement: [{ name: "Uncoil", url: "https://www.uncoil.dev" }, ...comparisons.map((c) => ({ name: c.name, url: `https://www.uncoil.dev/compare/${c.slug}` }))].map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.name, url: item.url })),
    },
  ];
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <BestToolsTop />
      <BestToolsBody />
      <Closing />
    </div>
  );
}
