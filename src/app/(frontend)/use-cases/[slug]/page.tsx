import type { Metadata } from "next";
import { pageMetadata, breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { notFound } from "next/navigation";
import { UseCasePage as UseCaseView } from "@/components/marketing/use-case/use-case-page";
import { getUseCase, useCases, type UseCaseSlug } from "@/lib/use-cases";

// These use cases share a head term with a long blog guide. The guide keeps "X observability"; the use case page takes the product angle so the two do not compete.
const guideTwins: Partial<Record<string, string>> = { voice: "Uncoil for voice agents", browser: "Uncoil for browser agents", mcp: "Uncoil for MCP servers", "multi-agent": "Uncoil for multi-agent systems", "tool-calling": "Uncoil for tool-calling agents" };

export function generateStaticParams() { return Object.keys(useCases).map((slug) => ({ slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> { const { slug } = await params; const page = getUseCase(slug); if (!page) return {};
  // Use case pages are short product summaries built from one template, so they stay out of search while the long guides carry each topic.
  return { ...pageMetadata({ title: guideTwins[slug] ?? `${page.title} observability`, description: page.description, path: `/use-cases/${slug}` }), robots: { index: false, follow: true } };
}

export default async function UseCasePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = getUseCase(slug);
  if (!page) notFound();

  const schema = [breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: page.title, path: `/use-cases/${slug}` }])];

  return <main className="overflow-x-clip bg-[#090909]"><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} /><UseCaseView slug={slug as UseCaseSlug} /></main>;
}
