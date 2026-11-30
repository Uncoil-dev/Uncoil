// Contributor workflow notes that are published in the content repo but never served as articles: the route returns 404 for them.
const INTERNAL_POST_SLUGS = new Set(["how-to-write-uncoil-blog-posts"]);

export function isInternalPost(slug: string | undefined | null): boolean {
  return !!slug && INTERNAL_POST_SLUGS.has(slug);
}
