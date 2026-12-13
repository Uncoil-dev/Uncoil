import { isInternalPost } from "./internal-posts";
import { comparisons } from "./seo-pages";

const comparedPosts = new Set(comparisons.map((c) => c.post).filter(Boolean));

/**
 * Posts that blog lists, the feed and the sitemap may link to. Contributor notes are left out, and so are the
 * comparison posts: their own address redirects to the compare page that shows their full text.
 */
export function listedPosts<T extends { slug?: string | null }>(posts: readonly T[]): T[] {
  return posts.filter((post) => !!post.slug && !isInternalPost(post.slug) && !comparedPosts.has(post.slug));
}
