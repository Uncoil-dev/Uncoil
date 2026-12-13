import { withBlogFeed } from "@/lib/blog-feed";
import { breadcrumbJsonLd, itemListJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { ArticleIndex } from "@/components/blog/front";
import { BlogTop } from "@/components/blog/blog-shelves";
import { NewsBand, StartHere, TopicTiles, TryBand } from "@/components/blog/blog-sections";
import { PAPER } from "@/components/marketing/home/hero";
import { BlogEnd, WriterNote } from "@/components/blog/blog-end";
import type { ListPost } from "@/components/blog/post-rows";
import { getReadingTime } from "@/components/blog/reading-time";
import { GRAIN, INK_GRID } from "@/components/marketing/home/paper";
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
  // Topics with the most articles first, each with its articles newest first.
  const topics = categories
    .map((name) => ({ name, posts: list.filter((p) => p.categories.includes(name)) }))
    .filter((t) => t.posts.length)
    .sort((a, b) => b.posts.length - a.posts.length);
  const shelves = topics.slice(0, 4);

  return (
    <div className="overflow-x-clip bg-[#eceae3] text-[#090909]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Blog", path: "/blog" }]), itemListJsonLd("Uncoil blog", list.map((p) => ({ name: p.title, path: `/blog/${p.slug}` })))]) }}
      />
      <div className="relative isolate" style={PAPER}>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
        <BlogTop total={list.length} lead={list[0]} latest={list.slice(1)} topics={topics} />
      </div>
      <SeamBand from={PAPER} to={INK_GRID} kind="dissolve" seed={3} />
      <TryBand />
      <SeamBand from={INK_GRID} to={PAPER} kind="stairs" seed={5} />
      <div className="relative isolate" style={PAPER}>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
        <StartHere posts={list} />
        {shelves[0] ? <TopicTiles topic={shelves[0]} /> : null}
      </div>
      {shelves[1] ? (
        <>
          <SeamBand from={PAPER} to={INK_GRID} kind="dissolve" seed={9} />
          <TopicTiles topic={shelves[1]} on="ink" />
          <SeamBand from={INK_GRID} to={PAPER} kind="stairs" seed={11} />
        </>
      ) : null}
      <div className="relative isolate" style={PAPER}>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
        {shelves.slice(2).map((t) => <TopicTiles key={t.name} topic={t} />)}
        <NewsBand />
        <ArticleIndex posts={list} topics={topics.map((t) => t.name)} />
        <div className="px-5 pb-16 md:px-10 md:pb-24">
          <div className="mx-auto max-w-[50rem]">
            <WriterNote>
              <p>I build Uncoil by myself, and I write these while doing it. Each one is what I needed to know to trace, test or pay for an agent, written down so you don&apos;t have to find it the slow way.</p>
              <p>If one is wrong, out of date, or missing the thing you came for, write to me. I read every note.</p>
            </WriterNote>
          </div>
        </div>
      </div>
      <SeamBand from={PAPER} to={INK_GRID} kind="dissolve" seed={7} />
      <BlogEnd />
    </div>
  );
}
