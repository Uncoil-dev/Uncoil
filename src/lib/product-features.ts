/** Slugs of the /product/<slug> pages. The page route and the sitemap both read this list. */
export const productFeatureSlugs = ["trace-viewer", "cost-dashboard", "tool-calls", "llm-calls", "failures", "reports", "runtime-control", "evaluation-engine", "lifecycle"] as const;

export type ProductFeatureSlug = (typeof productFeatureSlugs)[number];

/** True only for the listed /product/<slug> pages; inherited object keys such as "constructor" are not slugs. */
export function isProductFeatureSlug(slug: string): slug is ProductFeatureSlug {
  return (productFeatureSlugs as readonly string[]).includes(slug);
}
