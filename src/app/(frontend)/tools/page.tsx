import { appHref } from "@/lib/app-links";
import { breadcrumbJsonLd, jsonLdString, pageMetadata, SITE_URL } from "@/lib/seo";
import { PageHeader } from "@/components/marketing/page-header";
import { WorkbenchScene } from "@/components/marketing/directory/scenes";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { NewsletterPanel } from "@/components/marketing/newsletter-panel";
import { CheckVersusTrack, PasteSafety, ToolFinder } from "@/components/marketing/tools/tools-hub";
import { toolPath, tools } from "@/lib/tools/registry";

const path = "/tools";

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
      <PageHeader eyebrow="Free tools" title="Tools for people building agents." lede="Debug a log, count tokens, compare prices, check a prompt, fix JSON. No sign-up, and nothing you paste leaves your browser." scene={<WorkbenchScene />}>
        <HeaderAction href="#tools">Pick a tool</HeaderAction>
        <HeaderAction href={appHref("/sign-up")} kind="secondary">Track your agent with Uncoil</HeaderAction>
      </PageHeader>
      <ToolFinder />
      <PasteSafety />
      <CheckVersusTrack />
      <div className="bg-[#090909] px-5 pb-16 text-[#eceae3] md:px-10">
        <div className="mx-auto max-w-[1280px]"><NewsletterPanel source="tools-index" heading="Get new tools and cost guides when they land." /></div>
      </div>
    </div>
  );
}
