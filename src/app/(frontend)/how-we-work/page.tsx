import { pageMetadata, breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { SignpostScene } from "@/components/marketing/company/scenes";
import { PageHeader } from "@/components/marketing/page-header";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { HowWeWorkBody } from "@/components/marketing/company/how-we-work-body";

export const metadata = pageMetadata({
  title: "How Uncoil works with customers",
  description: "Public pricing, MIT-licensed code, where data is stored, how to export and delete it, how support works and what Uncoil does not do, each with a source link.",
  path: "/how-we-work",
});

export default function HowWeWorkPage() {
  const schema = [breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "How we work", path: "/how-we-work" }])];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <PageHeader eyebrow="Company / how we work" title="How we work with customers" lede="Terms you can read in a minute. Each line links to the page that shows it." scene={<SignpostScene />}>
        <HeaderAction href="/pricing">Pricing</HeaderAction>
        <HeaderAction href="/contact" kind="secondary">Contact us</HeaderAction>
      </PageHeader>
      <HowWeWorkBody />
    </div>
  );
}
