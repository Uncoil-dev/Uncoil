import type { Metadata } from "next";
import { articleJsonLd, breadcrumbJsonLd, docMetadata, jsonLdString, pageMetadata } from "@/lib/seo";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DocsActions } from "@/components/docs/docs-actions";
import { DocsSidebar } from "@/components/docs/docs-sidebar";
import { ReadPlayhead } from "@/components/reading/read-playhead";
import { LegalToc } from "@/components/reading/legal-toc";
import { BODY, LABEL } from "@/components/marketing/home/ui";
import { MarkdocDoc } from "@/components/docs/markdoc-doc";
import { DocsStart } from "@/components/docs/docs-front";
import { PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { getAdjacentDocs, getDocBySegments, getDocs, getDocMarkdown } from "@/lib/markdoc-docs";

const CREAM = { backgroundColor: "#eceae3" };
const INK = { backgroundColor: "#090909" };
const TURN = "transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]";

export function generateStaticParams() {
  return getDocs().map((doc) => ({ slug: [doc.slug] }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string[] }> }): Promise<Metadata> {
  const doc = getDocBySegments((await params).slug);
  return doc ? docMetadata(doc, pageMetadata({ title: doc.title, description: doc.description, path: `/docs/${doc.slug}` })) : {};
}

export default async function DocsArticlePage({ params }: { params: Promise<{ slug: string[] }> }) {
  const doc = getDocBySegments((await params).slug);
  if (!doc) notFound();

  const docs = getDocs();
  const navigationDocs = docs.map(({ slug, title, section }) => ({ slug, title, section }));
  const markdown = getDocMarkdown(doc.slug) ?? "";
  const { previous, next } = getAdjacentDocs(docs, doc.slug);

  const toc = doc.headings.filter((h) => h.level === 2).map((h) => ({ id: h.id, title: h.title }));

  const structuredData = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Docs", path: "/docs" }, { name: doc.title, path: `/docs/${doc.slug}` }]),
    articleJsonLd({ headline: doc.title, description: doc.description, path: `/docs/${doc.slug}`, type: "TechArticle", dateModified: doc.lastUpdated }),
  ];

  return (
    <div className="bg-[#eceae3] text-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(structuredData) }} />
      <ReadPlayhead sections={toc} />
      <PaperGround marks="docsRead" rich className="border-b-2 border-[#090909]">
        <header className="relative mx-auto w-full max-w-[1440px] px-5 pb-10 pt-14 md:px-10 md:pb-14 md:pt-20">
          <p className={`flex flex-wrap items-center gap-3 text-[#090909]/60 ${LABEL}`}>
            <Link href="/docs" className="inline-flex min-h-8 items-center gap-2 transition-colors hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
              <ArrowLeft className="size-3.5" aria-hidden="true" /> Docs
            </Link>
            <span aria-hidden="true">/</span>
            <span>{doc.section}</span>
          </p>
          <h1 className="mt-6 max-w-5xl text-balance font-pixel normal-case text-[clamp(2.2rem,4.4vw,4rem)] leading-[0.94] tracking-[-0.06em]">{doc.title}</h1>
          <p className={`mt-5 max-w-3xl text-[#090909]/75 ${BODY}`}>{doc.description}</p>
        </header>
      </PaperGround>
      <div className="mx-auto grid max-w-[1440px] lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_260px]">
        <DocsSidebar docs={navigationDocs} activeSlug={doc.slug} />
        <div className="min-w-0 px-5 py-10 md:px-10 lg:border-l-2 lg:border-[#090909] lg:px-14 lg:py-14">
          <div className="mb-10 xl:hidden"><DocsActions markdown={markdown} installUrl="/docs/mcp-server" /></div>
          <article><MarkdocDoc content={doc.content} /></article>
          <nav aria-label="Previous and next guide" className="mt-16 grid max-w-[760px] gap-5 sm:grid-cols-2">
            {previous ? (
              <Link href={`/docs/${previous.slug}`} className={`group flex flex-col border-2 border-[#090909] bg-[#eceae3] p-6 shadow-[5px_5px_0_0_#090909] ${TURN}`}>
                <span className={`flex items-center gap-2 opacity-60 ${LABEL}`}><ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-1 motion-reduce:transition-none" aria-hidden="true" /> Previous</span>
                <span className="mt-4 block font-pixel text-[1.6rem] leading-none tracking-[-0.05em]">{previous.title}</span>
              </Link>
            ) : <span className="max-sm:hidden" />}
            {next ? (
              <Link href={`/docs/${next.slug}`} className={`group flex flex-col border-2 border-[#090909] bg-[#eceae3] p-6 shadow-[5px_5px_0_0_#090909] sm:items-end sm:text-right ${TURN}`}>
                <span className={`flex items-center gap-2 opacity-60 ${LABEL}`}>Next <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" /></span>
                <span className="mt-4 block font-pixel text-[1.6rem] leading-none tracking-[-0.05em]">{next.title}</span>
              </Link>
            ) : null}
          </nav>
        </div>
        <aside className="hidden border-l-2 border-[#090909] px-6 py-10 xl:block">
          <div className="sticky top-28">
            {toc.length > 1 ? <div className="mb-10 max-h-[45vh] overflow-y-auto"><LegalToc items={toc} /></div> : null}
            <p className={`text-[#090909]/60 ${LABEL}`}>This page</p>
            <div className="mt-4"><DocsActions markdown={markdown} installUrl="/docs/mcp-server" /></div>
            <p className={`mt-10 text-[#090909]/60 ${LABEL}`}>For your coding agent</p>
            <p className="mt-3 text-sm leading-6 text-[#090909]/70">Claude Code, Cursor and Codex can read every guide through the docs MCP server.</p>
            <Link href="/docs/mcp-server" className={`mt-4 inline-flex border-b-2 border-[#090909] pb-0.5 hover:bg-[#090909] hover:text-[#eceae3] ${LABEL}`}>Set it up</Link>
          </div>
        </aside>
      </div>
      <SeamBand from={CREAM} to={INK} kind="dissolve" seed={4} />
      <DocsStart />
    </div>
  );
}
