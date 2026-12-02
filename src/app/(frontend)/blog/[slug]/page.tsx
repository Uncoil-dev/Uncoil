import { ArrowLeft } from "lucide-react";
import { Closing } from "@/components/marketing/feature/feature-page";
import { BODY, LABEL } from "@/components/marketing/home/ui";
import { LegalToc } from "@/components/reading/legal-toc";
import { AuthorBio } from "@/components/blog/author-bio";
import { MarkdocRichText } from "@/components/blog/markdoc-rich-text";
import { BlogTableOfContents } from "@/components/blog/blog-table-of-contents";
import { ReadPlayhead } from "@/components/reading/read-playhead";
import { RelatedPosts } from "@/components/blog/related-posts";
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
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

export const revalidate = 60;

// Each "X vs Uncoil" post has a matching /compare page that now carries the full article, so the post points search engines there.
const comparePageFor = (slug: string) => comparisons.find((c) => c.post === slug)?.slug;
const canonicalPath = (slug: string) => { const compare = comparePageFor(slug); return compare ? `/compare/${compare}` : `/blog/${slug}`; };
export const dynamicParams = false;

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
  const at = all.findIndex((p) => p.slug === post.slug);
  const next = all[at + 1] ?? all[0];
  const tocItems = post.headings.filter((h) => h.level === 2).map((h) => ({ id: h.id, title: h.text }));
  const heroUrl = post.heroImage?.hero || post.heroImage?.src;
  const isMonitoringPost = post.slug === "ai-agent-monitoring";
  const articleClassName = isMonitoringPost ? "blog-post--monitoring" : undefined;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#eceae3] text-[#090909]">
      <ReadPlayhead sections={tocItems} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(post)).replace(/</g, "\\u003c") }}
      />
      <article className={articleClassName}>
        <header className="bg-[#090909] text-[#eceae3]">
          <div className={`${WRAP} pb-12 pt-16 md:pb-16 md:pt-20`}>
            <Link href="/blog" className={`inline-flex items-center gap-2 text-[#eceae3]/70 transition-colors hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${LABEL}`}>
              <ArrowLeft className="size-3.5" aria-hidden="true" /> All articles
            </Link>
            <h1 className="blog-post__title mt-8 max-w-5xl text-balance font-pixel normal-case text-[clamp(2.2rem,4.4vw,4rem)] leading-[0.94] tracking-[-0.06em]">{post.title}</h1>
            <p className={`mt-6 max-w-3xl text-pretty text-[#eceae3]/75 ${BODY}`}>{post.excerpt}</p>
            <div className={`mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-[#eceae3]/60 ${LABEL}`}>
              {categories[0] ? <span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">{categories[0].replace(/-/g, " ")}</span> : null}
              <time dateTime={getPostDate(post)}>{formatDate(getPostDate(post))}</time>
              <span>{post.author}</span>
              <span>{getReadingTime(post.plainText)} min read</span>
            </div>
          </div>
        </header>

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
            {heroUrl ? (
              <div className="relative mb-12 aspect-[16/9] overflow-hidden border-2 border-[#090909] bg-[#090909]">
                <Image src={heroUrl} alt={post.heroImage?.alt || post.title} fill sizes="(min-width: 1280px) 820px, 100vw" className="object-cover" />
              </div>
            ) : null}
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

            <RelatedPosts posts={post.relatedPosts} currentSlug={post.slug} categories={post.categories} heading={isMonitoringPost ? "Recommended posts" : "Related posts"} />
          </div>
        </div>
      </article>

      <div className={WRAP} aria-hidden="true">
        <div className="h-0.5 bg-[#090909]" />
      </div>
      <div className="pt-10 md:pt-14">
        <Closing
          line="Now watch your own."
          label="Where to go next"
          next={[
            ...(next && next.slug !== post.slug ? [{ href: `/blog/${next.slug}`, title: "Next article", sub: next.title }] : []),
            { href: "/docs/quickstart", title: "Quickstart", sub: "Install the SDK and send a first run." },
            { href: "/blog", title: "All articles", sub: "Back to the whole shelf." },
          ]}
        />
      </div>
    </div>
  );
}
