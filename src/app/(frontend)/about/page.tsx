import { pageMetadata, breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { AboutScene } from "@/components/marketing/company/scenes";
import { PageHeader } from "@/components/marketing/page-header";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { ORG_PROFILES } from "@/lib/about";
import { AboutClosing, FindUs, OtherUncoil, WaysIn, WhatItIs } from "@/components/marketing/about/about-sections";

export const metadata = pageMetadata({
  title: "About us",
  description: "Uncoil at uncoil.dev is an observability and evaluation platform for AI agents: traces, tool calls, cost, alerts and release checks. Find our SDKs and docs.",
  path: "/about",
});

const profiles: Record<(typeof ORG_PROFILES)[number], readonly [string, string]> = {
  "https://github.com/Uncoil-dev/Uncoil": ["Source code", "GitHub"],
  "https://www.npmjs.com/package/@uncoil.dev/sdk": ["TypeScript SDK", "npm"],
  "https://pypi.org/project/uncoil-sdk/": ["Python SDK", "PyPI"],
};

export default function AboutPage() {
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "About", path: "/about" }]),
    { "@context": "https://schema.org", "@type": "AboutPage", name: "About Uncoil", url: "https://www.uncoil.dev/about", about: { "@type": "Organization", name: "Uncoil", url: "https://www.uncoil.dev", sameAs: ORG_PROFILES } },
  ];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <PageHeader eyebrow="Company / about" title="About Uncoil" lede="Uncoil is an observability and evaluation platform for AI agents, at uncoil.dev." scene={<AboutScene />}>
        <HeaderAction href="/docs/quickstart">Send your first trace</HeaderAction>
        <HeaderAction href="/contact" kind="secondary">Contact us</HeaderAction>
      </PageHeader>
      <WhatItIs />
      <WaysIn />
      <OtherUncoil />
      <FindUs profiles={ORG_PROFILES.map((href) => [...profiles[href], href] as const)} />
      <AboutClosing />
    </div>
  );
}
