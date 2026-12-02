import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseReleaseLog } from "@/lib/changelog-feed";
import { jsonLdString, pageBreadcrumbJsonLd, pageMetadata } from "@/lib/seo";
import { buildChapters } from "@/components/marketing/changelog/changelog-data";
import { ChangelogPage as Changelog } from "@/components/marketing/changelog/changelog-page";

const baseMetadata = pageMetadata({ title: "Changelog: new in Uncoil", description: "Release notes for Uncoil: new tracing, cost, alert and evaluation features for AI agent observability, shipped week by week.", path: "/changelog" });

export const metadata = { ...baseMetadata, alternates: { ...baseMetadata.alternates, types: { "application/rss+xml": "/changelog/rss.xml" } } };

const chapters = buildChapters(parseReleaseLog(readFileSync(resolve(process.cwd(), "docs/releases.md"), "utf8")));

export default function ChangelogPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(pageBreadcrumbJsonLd("Changelog", "/changelog")) }} />
      <Changelog chapters={chapters} />
    </>
  );
}
