import { comparisons } from "@/lib/seo-pages";

/** The guides for the tools people move from, taken from the comparison data. */
export function moveGuides() {
  return (["langfuse", "langsmith", "helicone"] as const)
    .map((slug) => comparisons.find((c) => c.slug === slug))
    .filter((c) => c !== undefined)
    .map((c) => ({ slug: c.slug, name: c.name, steps: c.switching ?? [] }));
}
