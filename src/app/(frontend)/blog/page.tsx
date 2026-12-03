import { withBlogFeed } from "@/lib/blog-feed";
import { breadcrumbJsonLd, itemListJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { JournalHero, TopicStory, TraceArchive, type JournalPost } from "@/components/blog/journal";
import { getReadingTime } from "@/components/blog/reading-time";
import { Closing } from "@/components/marketing/feature/feature-page";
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
  }));
  const topics = categories
    .map((name) => ({ name, posts: journal.filter((p) => p.categories.includes(name)) }))
    .sort((a, b) => b.posts.length - a.posts.length)
    .slice(0, 4)
    .map((t) => ({ name: t.name, count: t.posts.length, posts: t.posts.slice(0, 3) }));

  return (
    <main className="overflow-x-clip bg-[#eceae3] text-[#090909]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Blog", path: "/blog" }]), itemListJsonLd("Uncoil blog", journal.map((p) => ({ name: p.title, path: `/blog/${p.slug}` })))]) }}
      />
      <JournalHero posts={journal} total={journal.length} />
      {topics.length ? <TopicStory topics={topics} /> : null}
      <TraceArchive posts={journal} categories={categories} />
      <div className="mx-auto w-full max-w-[1360px] px-5 md:px-10" aria-hidden="true">
        <div className="h-0.5 bg-[#090909]" />
      </div>
      <div className="pt-10 md:pt-14">
        <Closing
          line="Now watch your own."
          label="More to read"
          next={[
            { href: "/docs", title: "Docs", sub: "Install the SDK and send a first run." },
            { href: "/changelog", title: "Changelog", sub: "Every change to Uncoil, newest first." },
            { href: "/product/trace-viewer", title: "Trace viewer", sub: "Every step of one run on one screen." },
          ]}
        />
      </div>
    </main>
  );
}
