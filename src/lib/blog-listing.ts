import { isInternalPost } from "./internal-posts";
import { selectRelatedPosts, type RelatedPostCandidate } from "./related-posts";
import { comparisons } from "./seo-pages";

const comparedPosts = new Set(comparisons.map((c) => c.post).filter(Boolean));

/**
 * Posts that blog lists, the feed and the sitemap may link to. Contributor notes are left out, and so are the
 * comparison posts: their own address redirects to the compare page that shows their full text.
 */
export function listedPosts<T extends { slug?: string | null }>(posts: readonly T[]): T[] {
  return posts.filter((post) => !!post.slug && !isInternalPost(post.slug) && !comparedPosts.has(post.slug));
}

/** The "read next" cards under a post: curated picks first, then same-category posts, from the same list the index uses. */
export function readNextPosts<T extends RelatedPostCandidate & { relatedPosts?: string[] | null }>(post: T, published: readonly T[]): T[] {
  const candidates = listedPosts(published);
  const picked = selectRelatedPosts({ posts: candidates, preferredSlugs: post.relatedPosts, currentSlug: post.slug, categories: post.categories });
  return picked.map((p) => candidates.find((c) => c.slug === p.slug)).filter((p): p is T => !!p);
}
