import { getPostDate, getPublishedPosts } from "@/lib/markdoc-blog";
import { getPublicDocs } from "@/lib/markdoc-docs";
import { comparisons, integrationPages, isIndexedIntegration } from "@/lib/seo-pages";
import { answers } from "@/lib/answers";
import { productFeatureSlugs } from "@/lib/product-features";
import { tools } from "@/lib/tools/registry";
import { LEGAL_UPDATED } from "@/lib/legal-dates";
import type { MetadataRoute } from "next";
import { listedPosts } from "@/lib/blog-listing";

// Days a static page's own content last changed. A page without a known day gets no date:
// Google uses lastmod only while a site's dates are consistently accurate, so a guess is worse than none.
const PAGE_LAST_MODIFIED: Record<string, Date> = {
  "/": new Date("2026-12-26T00:00:00.000Z"),
  "/pricing": new Date("2026-12-31T00:00:00.000Z"),
  "/best-llm-observability-tools": new Date("2027-01-01T00:00:00.000Z"),
  "/roadmap": new Date("2026-12-31T00:00:00.000Z"),
  "/about": new Date("2026-11-08T03:29:55.000Z"),
  "/how-we-work": new Date("2026-11-27T00:00:00.000Z"),
  "/contact": new Date("2026-11-08T03:29:55.000Z"),
  "/security": new Date("2026-12-09T00:00:00.000Z"),
  "/rate-limits": new Date("2026-12-09T00:00:00.000Z"),
  "/startups": new Date("2026-12-26T00:00:00.000Z"),
  "/status": new Date("2026-11-08T03:29:55.000Z"),
};
const pageLastModified = (path: string): Date | undefined => PAGE_LAST_MODIFIED[path];
// Docs and answers carry their own date; without a valid one they get none.
const docLastModified = (lastUpdated?: string) => {
  const date = new Date(lastUpdated ?? "");
  return Number.isNaN(date.getTime()) ? undefined : date;
};
const newest = (dates: (Date | undefined)[]) => {
  const times = dates.flatMap((date) => (date ? [date.getTime()] : []));
  return times.length > 0 ? new Date(Math.max(...times)) : undefined;
};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://www.uncoil.dev";

  const posts = await getPublishedPosts();
  const blogPosts = listedPosts(posts).map((post) => ({
    url: `${baseUrl}/blog/${post.slug}`,
    lastModified: new Date(getPostDate(post)),
    changeFrequency: "weekly" as const,
    priority: 0.8,
  }));

  const newestPostDate = newest(posts.map((post) => docLastModified(getPostDate(post))));

  const newestCompareDate = newest(comparisons.map((c) => docLastModified(`${c.lastChecked}T00:00:00.000Z`)));

  const documentation = getPublicDocs();
  // The docs index changes whenever one of its pages does, so it takes the newest page date.
  const docsIndexModified = newest(documentation.map((doc) => docLastModified(doc.lastUpdated)));

  return [
    { url: baseUrl, lastModified: pageLastModified("/"), changeFrequency: "weekly", priority: 1.0 },
    { url: `${baseUrl}/blog`, lastModified: newestPostDate, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/pricing`, lastModified: pageLastModified("/pricing"), changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/health-report`, lastModified: new Date("2026-11-19T00:00:00.000Z"), changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/health-report/sample`, lastModified: new Date("2026-11-19T00:00:00.000Z"), changeFrequency: "monthly", priority: 0.6 },
    { url: `${baseUrl}/roadmap`, lastModified: pageLastModified("/roadmap"), changeFrequency: "weekly", priority: 0.6 },
    { url: `${baseUrl}/integrations`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${baseUrl}/startups`, lastModified: pageLastModified("/startups"), changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/security`, lastModified: pageLastModified("/security"), changeFrequency: "monthly", priority: 0.6 },
    { url: `${baseUrl}/rate-limits`, lastModified: pageLastModified("/rate-limits"), changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/status`, lastModified: pageLastModified("/status"), changeFrequency: "daily", priority: 0.5 },
    { url: `${baseUrl}/contact`, lastModified: pageLastModified("/contact"), changeFrequency: "monthly", priority: 0.5 },
    { url: `${baseUrl}/privacy`, lastModified: new Date(`${LEGAL_UPDATED["/privacy"]}T00:00:00.000Z`), changeFrequency: "yearly", priority: 0.3 },
    { url: `${baseUrl}/cookie-policy`, lastModified: new Date(`${LEGAL_UPDATED["/cookie-policy"]}T00:00:00.000Z`), changeFrequency: "yearly", priority: 0.3 },
    { url: `${baseUrl}/terms`, lastModified: new Date(`${LEGAL_UPDATED["/terms"]}T00:00:00.000Z`), changeFrequency: "yearly", priority: 0.3 },
    { url: `${baseUrl}/changelog`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${baseUrl}/docs`, lastModified: docsIndexModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${baseUrl}/tools`, changeFrequency: "monthly", priority: 0.8 },
    ...tools.map((t) => ({ url: `${baseUrl}/tools/${t.slug}`, changeFrequency: (t.slug === "ai-api-status" ? "daily" : "monthly") as "daily" | "monthly", priority: 0.8 })),
    { url: `${baseUrl}/about`, lastModified: pageLastModified("/about"), changeFrequency: "monthly", priority: 0.6 },
    { url: `${baseUrl}/how-we-work`, lastModified: pageLastModified("/how-we-work"), changeFrequency: "monthly", priority: 0.5 },
    ...answers.map((a) => ({ url: `${baseUrl}/answers/${a.slug}`, lastModified: docLastModified(a.updated), changeFrequency: "monthly" as const, priority: 0.7 })),
    ...documentation.map((doc) => ({ url: `${baseUrl}/docs/${doc.slug}`, lastModified: docLastModified(doc.lastUpdated), changeFrequency: "monthly" as const, priority: 0.7 })),
    ...productFeatureSlugs.map((slug) => ({ url: `${baseUrl}/product/${slug}`, changeFrequency: "monthly" as const, priority: 0.8 })),
    { url: `${baseUrl}/best-llm-observability-tools`, lastModified: pageLastModified("/best-llm-observability-tools"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${baseUrl}/compare`, lastModified: newestCompareDate, changeFrequency: "monthly", priority: 0.8 },
    ...comparisons.map((c) => ({ url: `${baseUrl}/compare/${c.slug}`, lastModified: new Date(`${c.lastChecked}T00:00:00.000Z`), changeFrequency: "monthly" as const, priority: 0.8 })),
    ...integrationPages.filter(isIndexedIntegration).map((p) => ({ url: `${baseUrl}/integrations/${p.slug}`, changeFrequency: "monthly" as const, priority: 0.7 })),
    ...blogPosts,
  ];
}
