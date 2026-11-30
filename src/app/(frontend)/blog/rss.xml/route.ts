import { buildBlogRss } from "@/lib/blog-feed";
import { getPublishedPosts } from "@/lib/markdoc-blog";

export const dynamic = "force-static";

export async function GET() {
  const rss = buildBlogRss(getPublishedPosts());

  return new Response(rss, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
