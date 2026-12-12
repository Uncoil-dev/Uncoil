import { BlogClose } from "@/components/blog/blog-close";
import { ArticleTop } from "@/components/blog/article-top";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { LABEL } from "@/components/marketing/home/ui";
import { LegalToc } from "@/components/reading/legal-toc";
import { AuthorBio } from "@/components/blog/author-bio";
import { MarkdocRichText } from "@/components/blog/markdoc-rich-text";
import { BlogTableOfContents } from "@/components/blog/blog-table-of-contents";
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
const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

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
      publishedTime: getPostDate(post),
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
      datePublished: getPostDate(post),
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
  const tocItems = post.headings.filter((h) => h.level === 2).map((h) => ({ id: h.id, title: h.text }));
  const heroUrl = post.heroImage?.hero || post.heroImage?.src;
  const isMonitoringPost = post.slug === "ai-agent-monitoring";
  const articleClassName = isMonitoringPost ? "blog-post--monitoring" : undefined;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#eceae3] text-[#090909]">
      {minutes >= LONG_READ_MINUTES ? <ReadPlayhead /> : null}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(post)).replace(/</g, "\\u003c") }}
      />
      <article className={articleClassName}>
        <ArticleTop
          title={post.title}
          excerpt={post.excerpt}
          date={getPostDate(post)}
          dateLabel={formatDate(getPostDate(post))}
          author={post.author}
          minutes={minutes}
          topic={categories[0]?.replace(/-/g, " ")}
          image={heroUrl}
          alt={post.heroImage?.alt || post.title}
        />

        <PaperGround marks="blogRead">

        <div className={`${WRAP} blog-post__body grid gap-10 py-12 md:py-16 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-16 xl:grid-cols-[220px_minmax(0,820px)]`}>
          <aside className="hidden lg:block">
            <div className="sticky top-28">
              {tocItems.length > 2 ? <LegalToc items={tocItems} /> : null}
              <div className="mt-8 border-t-2 border-[#090909] pt-6">
                <ShareButtons title={post.title} />
              </div>
            </div>
          </aside>
          <div className="min-w-0">
            <div className="lg:hidden"><BlogTableOfContents headings={post.headings} /></div>
            <MarkdocRichText content={post.content} />

            {tags.length ? (
              <ul className={`mt-14 flex flex-wrap gap-x-5 gap-y-2 border-t-2 border-[#090909] pt-6 text-[#090909]/60 ${LABEL}`} aria-label="Tags">
                {tags.map((tag) => (
                  <li key={tag}>#{tag}</li>
                ))}
              </ul>
            ) : null}

            <div className="mt-10 flex flex-col gap-6">
              <AuthorBio author={post.author} />
              <div className="lg:hidden"><ShareButtons title={post.title} /></div>
            </div>
          </div>
        </div>
        </PaperGround>
      </article>

      <SeamBand from={GRID} to={INK_GRID} kind="dissolve" seed={9} />
      <BlogClose
        heading={isMonitoringPost ? "Recommended posts" : "Read next"}
        label="Where to go next"
        items={[
          ...related.map((p) => ({ href: `/blog/${p.slug}`, title: p.title, image: p.heroImage?.card || p.heroImage?.src })),
          { href: "/blog", title: "All articles", sub: "Back to the whole blog." },
        ]}
      />
    </div>
  );
}
