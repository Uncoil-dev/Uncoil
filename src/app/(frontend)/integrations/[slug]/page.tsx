import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { pageMetadata, breadcrumbJsonLd, faqJsonLd, jsonLdString, productJsonLd } from "@/lib/seo";
import { integrationPages, isIndexedIntegration } from "@/lib/seo-pages";
import { frameworkSetup } from "@/lib/framework-setups";
import { IntegrationDetail } from "@/components/marketing/integrations/detail";

export function generateStaticParams() {
  return integrationPages.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = integrationPages.find((item) => item.slug === slug);
  if (!p) return {};
  const metadata = pageMetadata({ title: p.title, description: p.description, path: `/integrations/${p.slug}` });
  return isIndexedIntegration(p) ? metadata : { ...metadata, robots: { index: false, follow: true } };
}

export default async function IntegrationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = integrationPages.find((item) => item.slug === slug);
  if (!p) notFound();
  const framework = frameworkSetup(p.slug);
  // Eight neighbours that differ from page to page, so 26 pages do not all repeat the same 25-link block.
  const at = integrationPages.findIndex((item) => item.slug === p.slug);
  const nextIntegrations = Array.from({ length: Math.min(8, integrationPages.length - 1) }, (_, i) => integrationPages[(at + 1 + i) % integrationPages.length]);
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Integrations", path: "/integrations" }, { name: p.name, path: `/integrations/${p.slug}` }]),
    productJsonLd({ name: p.title, description: p.description, path: `/integrations/${p.slug}` }),
    faqJsonLd(p.faq),
  ];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <IntegrationDetail p={p} framework={framework} next={nextIntegrations} />
    </>
  );
}
