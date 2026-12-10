import { withBlogFeed } from "@/lib/blog-feed";
import { breadcrumbJsonLd, itemListJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { JournalHero, TopicStory, TraceArchive, type JournalPost } from "@/components/blog/journal";
import { getReadingTime } from "@/components/blog/reading-time";
import { BlogClose } from "@/components/blog/blog-close";
import { PAPER } from "@/components/marketing/home/hero";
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
  const journal: JournalPost[] = posts.map((post) => ({
    slug: post.slug!,
    title: post.title,
    excerpt: post.excerpt,
    date: getPostDate(post),
    label: formatDate(getPostDate(post)),
    minutes: getReadingTime(post.plainText),
    categories: post.categories,
    image: post.heroImage?.card || post.heroImage?.src,
    alt: post.heroImage?.alt,
  }));
  const topics = categories
    .map((name) => ({ name, posts: journal.filter((p) => p.categories.includes(name)) }))
    .sort((a, b) => b.posts.length - a.posts.length)
    .slice(0, 4)
    .map((t) => ({ name: t.name, count: t.posts.length, posts: t.posts.slice(0, 3) }));

  return (
    <div className="overflow-x-clip bg-[#eceae3] text-[#090909]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Blog", path: "/blog" }]), itemListJsonLd("Uncoil blog", journal.map((p) => ({ name: p.title, path: `/blog/${p.slug}` })))]) }}
      />
      <JournalHero posts={journal} total={journal.length} />
      {topics.length ? (
        <>
          <SeamBand from={PAPER} to={{ backgroundColor: "#090909" }} kind="dissolve" seed={3} />
          <TopicStory topics={topics} />
          <SeamBand from={{ backgroundColor: "#090909" }} to={GRID} kind="stairs" seed={5} />
        </>
      ) : null}
      <PaperGround marks="blogShelf">
        <TraceArchive posts={journal} categories={categories} />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={7} />
      <BlogClose
        heading="More to read"
        label="More to read"
        items={[
          { href: "/product/trace-viewer", title: "Trace viewer", sub: "Every step of one run on one screen.", image: "/images/product-screens/trace-2.webp" },
          { href: "/product/cost-dashboard", title: "Cost dashboard", sub: "What each agent, model and user costs.", image: "/images/product-screens/costs-2.webp" },
          { href: "/docs/quickstart", title: "Quickstart", sub: "Install the SDK and send a first run.", image: "/images/product-screens/tracing-2.webp" },
        ]}
      />
    </div>
  );
}
