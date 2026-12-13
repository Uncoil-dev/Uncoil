import { withBlogFeed } from "@/lib/blog-feed";
import { breadcrumbJsonLd, itemListJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { ArticleIndex, BlogFront } from "@/components/blog/front";
import { BlogEnd, WriterNote } from "@/components/blog/blog-end";
import { topicName, type ListPost } from "@/components/blog/post-rows";
import { getReadingTime } from "@/components/blog/reading-time";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { isInternalPost } from "@/lib/internal-posts";
import { getCategoryOptions, getPostDate, getPublishedPosts } from "@/lib/markdoc-blog";

export const revalidate = 60;
export const metadata = withBlogFeed(pageMetadata({ title: "Blog: tracing, evals and cost for AI agents", description: "Guides on AI agent observability, tracing, evaluation, cost control and debugging in production, plus honest Uncoil vs alternatives comparisons.", path: "/blog" }));

function formatDate(date: string) {
  return new Date(date).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

export default async function BlogPage() {
  const [allPosts, categoryOptions] = await Promise.all([getPublishedPosts(), getCategoryOptions()]);
  const posts = allPosts.filter((post) => !isInternalPost(post.slug));
  const categories = categoryOptions.map((option) => option.value);
  const list: ListPost[] = posts.map((post) => ({
    slug: post.slug!,
    title: post.title,
    excerpt: post.excerpt,
    label: formatDate(getPostDate(post)),
    minutes: getReadingTime(post.plainText),
    categories: post.categories,
    image: post.heroImage?.card || post.heroImage?.src,
    alt: post.heroImage?.alt,
  }));
  // Topics with the most articles first; the frame up top shows the newest article and the newest in each of the three biggest.
  const topics = categories
    .map((name) => ({ name, posts: list.filter((p) => p.categories.includes(name)) }))
    .filter((t) => t.posts.length)
    .sort((a, b) => b.posts.length - a.posts.length);
  const shelves = list.length
    ? [{ name: "Newest", post: list[0] }, ...topics.slice(0, 3).map((t) => ({ name: topicName(t.name), post: t.posts[0] }))]
    : [];

  return (
    <div className="overflow-x-clip bg-[#eceae3] text-[#090909]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Blog", path: "/blog" }]), itemListJsonLd("Uncoil blog", list.map((p) => ({ name: p.title, path: `/blog/${p.slug}` })))]) }}
      />
      <BlogFront total={list.length} shelves={shelves} />
      <PaperGround marks="blogShelf">
        <ArticleIndex posts={list} topics={topics.map((t) => t.name)} />
        <div className="px-5 pb-16 md:px-10 md:pb-24">
          <div className="mx-auto max-w-[50rem]">
            <WriterNote>
              <p>I build Uncoil by myself, and I write these while doing it. Each one is what I needed to know to trace, test or pay for an agent, written down so you don&apos;t have to find it the slow way.</p>
              <p>If one is wrong, out of date, or missing the thing you came for, write to me. I read every note.</p>
            </WriterNote>
          </div>
        </div>
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="dissolve" seed={7} />
      <BlogEnd />
    </div>
  );
}
