import { BlogEnd, WriterNote } from "@/components/blog/blog-end";
import { PostTop } from "@/components/blog/post-top";
import { PostTrace } from "@/components/blog/post-trace";
import { GRAIN, INK_GRID } from "@/components/marketing/home/paper";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { MarkdocRichText } from "@/components/blog/markdoc-rich-text";
import { ReadPlayhead } from "@/components/reading/read-playhead";
import { ShareButtons } from "@/components/blog/share-buttons";
import { getReadingTime } from "@/components/blog/reading-time";
import {
  extractBlogFaqItems,
  getPostDate,
  getPublishedPost,
  getPublishedPosts,
  type BlogPost,
} from "@/lib/markdoc-blog";
import { articleJsonLd, fitDescription, fitTitle, fitTitleText, ogImageUrl } from "@/lib/seo";
import { isInternalPost } from "@/lib/internal-posts";
import { comparisons } from "@/lib/seo-pages";
import { selectRelatedPosts } from "@/lib/related-posts";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const revalidate = 60;

// Each "X vs Uncoil" post has a matching /compare page that now carries the full article, so the post points search engines there.
const comparePageFor = (slug: string) => comparisons.find((c) => c.post === slug)?.slug;
const canonicalPath = (slug: string) => { const compare = comparePageFor(slug); return compare ? `/compare/${compare}` : `/blog/${slug}`; };
export const dynamicParams = false;

/** Only articles at least this long (in reading minutes) get the thin reading line. */
const LONG_READ_MINUTES = 5;

export async function generateStaticParams() {
  const posts = await getPublishedPosts();
  return posts.filter((post) => post.slug && !isInternalPost(post.slug)).map((post) => ({ slug: post.slug! }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) return {};

  const metaTitle = post.seo?.metaTitle || post.title;
  const metaDescription = fitDescription(post.seo?.metaDescription || post.excerpt);
  const shareTitle = fitTitleText(metaTitle);
  const canonical = post.seo?.canonicalUrl || canonicalPath(slug);
  const image = ogImageUrl({ title: post.title, kicker: "Blog", sub: post.author ? `By ${post.author}` : undefined, kind: "blog" });

  return {
    title: fitTitle(metaTitle),
    description: metaDescription,
    openGraph: {
      title: shareTitle,
      description: metaDescription,
      url: canonical,
      siteName: "Uncoil",
      locale: "en_US",
      type: "article",
      publishedTime: post.publishedAt,
      modifiedTime: getPostDate(post),
      authors: post.author ? [post.author] : undefined,
      images: [{ url: image, width: 1200, height: 630, alt: post.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: shareTitle,
      description: metaDescription,
      images: [image],
    },
    alternates: {
      canonical,
    },
    robots: { index: !isInternalPost(slug), follow: true },
  };
}

function formatDate(dateString: string) {
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function jsonLd(post: BlogPost) {
  const canonical = post.seo?.canonicalUrl || `https://www.uncoil.dev${canonicalPath(post.slug!)}`;
  const image = post.heroImage?.og || post.heroImage?.src;
  const faqItems = extractBlogFaqItems(post.body);

  return [
    articleJsonLd({
      headline: post.title,
      description: post.excerpt,
      path: canonical,
      image,
      datePublished: post.publishedAt,
      dateModified: post.updatedAt || getPostDate(post),
      author: post.author,
    }),
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Uncoil", item: "https://www.uncoil.dev/" },
        { "@type": "ListItem", position: 2, name: "Blog", item: "https://www.uncoil.dev/blog" },
        { "@type": "ListItem", position: 3, name: post.title, item: canonical },
      ],
    },
    ...(faqItems.length
      ? [
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqItems.map((item) => ({
              "@type": "Question",
              name: item.question,
              acceptedAnswer: { "@type": "Answer", text: item.answer },
            })),
          },
        ]
      : []),
  ];
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post || isInternalPost(slug)) notFound();

  const categories = post.categories;
  const tags = post.tags;
  const all = (await getPublishedPosts()).filter((p) => !isInternalPost(p.slug));
  const related = selectRelatedPosts({ posts: all, preferredSlugs: post.relatedPosts, currentSlug: post.slug, categories });
  const minutes = getReadingTime(post.plainText);
  const isMonitoringPost = post.slug === "ai-agent-monitoring";
  const articleClassName = isMonitoringPost ? "blog-post--monitoring" : undefined;

  const parts = post.headings.filter((h) => h.level === 2);
  const next = related.slice(0, 3).map((r) => all.find((p) => p.slug === r.slug)).filter((p): p is BlogPost => !!p).map((p) => ({ slug: p.slug!, title: p.title, excerpt: p.excerpt, label: shortDate(getPostDate(p)), minutes: getReadingTime(p.plainText), categories: p.categories }));

  return (
    <div className="min-h-screen overflow-x-clip bg-[#eceae3] text-[#090909]">
      {minutes >= LONG_READ_MINUTES ? <ReadPlayhead /> : null}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(post)).replace(/</g, "\\u003c") }}
      />
      {/* The top and the text share one sheet: a single paper ground and grain, so the grid runs on without a seam. */}
      <article className={`relative isolate ${articleClassName ?? ""}`} style={PAPER}>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" style={GRAIN} />
        {/* The drafting marks run the whole sheet, so the column guides don't stop under the title. */}
        <HeroMarks />
        <PostTop
          title={post.title}
          excerpt={post.excerpt}
          date={post.publishedAt}
          dateLabel={formatDate(post.publishedAt)}
          updated={post.updatedAt}
          updatedLabel={post.updatedAt ? formatDate(post.updatedAt) : undefined}
          author={post.author}
          minutes={minutes}
        />
        <div className="blog-read relative">
          <div className="mx-auto grid w-full max-w-[1440px] px-5 pb-16 pt-6 md:px-10 md:pb-24 md:pt-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14 xl:gap-20">
            <PostTrace parts={parts.map(({ id, text }) => ({ id, text }))} minutes={minutes} below={<ShareButtons title={post.title} />} />
            <div className="min-w-0">
              <MarkdocRichText content={post.content} />
              <div className="mt-16 max-w-[720px]">
                <WriterNote tags={tags}>
                  <p>I build Uncoil by myself, and these articles come out of that work: what I needed to know to trace, test and pay for agents.</p>
                  <p>If something here is wrong or out of date, write to me and I&apos;ll fix it.</p>
                </WriterNote>
                <div className="mt-8 lg:hidden"><ShareButtons title={post.title} /></div>
              </div>
            </div>
          </div>
        </div>
      </article>

      <SeamBand from={PAPER} to={INK_GRID} kind="dissolve" seed={9} />
      <BlogEnd next={next} />
    </div>
  );
}

function shortDate(date: string) {
  return new Date(date).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
