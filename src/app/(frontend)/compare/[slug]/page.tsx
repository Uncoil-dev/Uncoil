import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { pageMetadata, breadcrumbJsonLd, faqJsonLd, jsonLdString, productJsonLd } from "@/lib/seo";
import { comparisons } from "@/lib/seo-pages";
import { CompareTop, Cost, INK, MoveOver, PAPER, PickSheet, Questions, SideBySide, TraceRun } from "@/components/marketing/compare/compare-sections";
import { Closing } from "@/components/marketing/home/closing";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { H2, H3, LABEL, WRAP, primary, secondary } from "@/components/marketing/home/ui";
import { MarkdocRichText } from "@/components/blog/markdoc-rich-text";
import { getPublishedPost } from "@/lib/markdoc-blog";
import { formatLastChecked } from "@/lib/seo-pages";

export function generateStaticParams() {
  return comparisons.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const c = comparisons.find((item) => item.slug === slug);
  if (!c) return {};
  return pageMetadata({
    title: `${c.name} alternative: Uncoil vs ${c.name}`,
    description: `Looking for a ${c.name} alternative? Uncoil vs ${c.name} on tracing, cost tracking, evaluation and hosting, and when each is the better choice.`,
    path: `/compare/${c.slug}`,
  });
}

export default async function ComparisonPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = comparisons.find((item) => item.slug === slug);
  if (!c) notFound();
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Compare", path: "/compare" }, { name: `Uncoil vs ${c.name}`, path: `/compare/${c.slug}` }]),
    productJsonLd({ name: `Uncoil vs ${c.name}`, description: c.oneLine, path: `/compare/${c.slug}` }),
    faqJsonLd(c.faq),
  ];
  const article = c.post ? await getPublishedPost(c.post) : null;
  const others = comparisons.filter((item) => item.slug !== c.slug);
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <CompareTop
        title={`Uncoil vs ${c.name}`}
        lede={c.oneLine}
        meta={<p className={`mt-4 text-[#090909]/55 ${LABEL}`}>{`${c.name} alternative`} · Facts last checked <time dateTime={c.lastChecked}>{formatLastChecked(c.lastChecked)}</time></p>}
        actions={
          <>
            <a href={appHref("/sign-up")} className={primary("cream")}>Start free</a>
            {article && <a href="#full-comparison" className={secondary("cream")}>Read the full comparison</a>}
          </>
        }
      >
        <PickSheet c={c} />
      </CompareTop>
      <SeamBand from={PAPER} to={INK} kind="dissolve" seed={3} />
      <TraceRun name={c.name} />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={2} />
      <PaperGround marks="versus">
        <SideBySide c={c} />
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="scan" seed={4} />
      <Cost c={c} />
      <SeamBand from={INK} to={GRID} kind="melt" seed={6} />
      <PaperGround marks="moves" rich>
        <MoveOver c={c} />
      </PaperGround>
      {article && (
        <PaperGround marks="note">
          <section id="full-comparison" aria-labelledby="full-title" className="scroll-mt-24 px-5 py-12 md:px-10 md:py-16">
            <div className={`${WRAP} grid gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-14`}>
              <h2 id="full-title" className={`${H3} lg:sticky lg:top-24 lg:self-start`}>{article.title}</h2>
              <div className="min-w-0 max-w-3xl border-2 border-[#090909] bg-[#eceae3] p-6 md:p-10"><MarkdocRichText content={article.content} /></div>
            </div>
          </section>
        </PaperGround>
      )}
      <PaperGround marks="asks">
        <section aria-labelledby="questions" className="px-5 py-12 md:px-10 md:py-16">
          <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-14`}>
            <div className="lg:sticky lg:top-24 lg:self-start">
              <h2 id="questions" className={H2}>Questions.</h2>
              <nav aria-labelledby="more-compare" className="mt-10">
                <p id="more-compare" className={`text-[#090909]/55 ${LABEL}`}>More comparisons</p>
                <ul className="mt-3 grid grid-cols-2 border-t-2 border-[#090909]">
                  {others.map((o) => (
                    <li key={o.slug} className="border-b border-[#090909]/20">
                      <Link href={`/compare/${o.slug}`} className="flex min-h-11 items-center justify-between gap-2 py-2 pr-3 text-[15px] hover:underline hover:underline-offset-4">Uncoil vs {o.name}</Link>
                    </li>
                  ))}
                  <li className="border-b border-[#090909]/20"><Link href="/pricing" className="flex min-h-11 items-center py-2 text-[15px] hover:underline hover:underline-offset-4">Pricing</Link></li>
                  <li className="border-b border-[#090909]/20"><Link href="/docs" className="flex min-h-11 items-center py-2 text-[15px] hover:underline hover:underline-offset-4">Docs</Link></li>
                </ul>
              </nav>
            </div>
            <Questions items={c.faq} />
          </div>
        </section>
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="dissolve" seed={5} />
      <Closing />
    </div>
  );
}
