import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { answers, answerFaqJsonLd, answerMetadata } from "@/lib/answers";
import { Eyebrow, HeaderAction } from "@/components/marketing/company/blocks";

export function generateStaticParams() {
  return answers.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const a = answers.find((item) => item.slug === slug);
  return a ? answerMetadata(a) : {};
}

export default async function AnswerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = answers.find((item) => item.slug === slug);
  if (!a) notFound();
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Answers", path: "/answers" }, { name: a.title, path: `/answers/${a.slug}` }]),
    answerFaqJsonLd(a),
  ];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />
      <section className="bg-[#090909] px-5 pb-16 pt-14 text-[#eceae3] md:px-10 md:pb-24 md:pt-20">
        <div className="mx-auto max-w-[1320px]">
          <Link href="/answers" className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#f4d44d] hover:underline">← All answers</Link>
          <div className="mt-8 grid gap-px border-2 border-[#eceae3] bg-[#eceae3] lg:grid-cols-[1.1fr_1fr]">
            <div className="bg-[#090909] p-8 md:p-12">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/45">Question</p>
              <h1 className="mt-5 font-pixel text-[clamp(1.9rem,4.2vw,3.6rem)] leading-[0.98] tracking-[-0.05em]">{a.question}</h1>
            </div>
            <div className="bg-[#f4d44d] p-8 text-black md:p-12">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-black/60">Short answer</p>
              <p className="mt-5 text-lg leading-8 md:text-xl md:leading-9">{a.answer}</p>
            </div>
          </div>
        </div>
      </section>
      <section className="border-t-2 border-[#eceae3]/25 bg-[#090909] px-5 pb-16 pt-14 text-[#eceae3] md:px-10 md:pb-24 md:pt-16">
        <div className="mx-auto max-w-[1320px]">
          <div className="max-w-3xl">
            <Eyebrow>In more detail</Eyebrow>
            {a.steps && (
              <ol className="mt-8 space-y-6">
                {a.steps.map((s, i) => (
                  <li key={s.heading} className="flex gap-4">
                    <span className="flex size-9 shrink-0 items-center justify-center border-2 border-[#eceae3] font-mono text-xs">{i + 1}</span>
                    <div><h2 className="font-mono text-xs uppercase tracking-[0.14em]">{s.heading}</h2><p className="mt-2 text-base leading-7 text-[#eceae3]/80">{s.body}</p></div>
                  </li>
                ))}
              </ol>
            )}
            {a.code && (
              <div className="mt-10 space-y-6">
                {a.code.map((c) => (
                  <figure key={c.label} className="border-2 border-[#eceae3] shadow-[6px_6px_0_0_#eceae3]">
                    <figcaption className="border-b-2 border-[#eceae3] px-4 py-3 font-mono text-[10px] uppercase tracking-[0.18em]">{c.label}</figcaption>
                    <pre className="overflow-x-auto p-4 font-mono text-xs leading-6"><code>{c.text}</code></pre>
                  </figure>
                ))}
              </div>
            )}
            {a.table && (
              <div className="mt-10 overflow-x-auto">
                <table className="w-full min-w-[34rem] border-2 border-[#eceae3] text-left text-sm">
                  <caption className="border-2 border-b-0 border-[#eceae3] bg-[#eceae3] px-4 py-3 text-left font-mono text-[10px] uppercase tracking-[0.18em] text-[#090909]">{a.table.caption}</caption>
                  <thead><tr className="border-b-2 border-[#eceae3]">{a.table.columns.map((c) => <th key={c} scope="col" className="px-4 py-3 font-mono text-[10px] font-normal uppercase tracking-[0.14em] text-[#eceae3]/70">{c}</th>)}</tr></thead>
                  <tbody>{a.table.rows.map((r) => <tr key={r[0]} className="border-b border-[#eceae3]/25 align-top">{r.map((c, i) => i === 0 ? <th key={c} scope="row" className="px-4 py-3 font-medium">{c}</th> : <td key={c} className="px-4 py-3 leading-6 text-[#eceae3]/80">{c}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
            <ul className="mt-12 space-y-8">
              {a.points.map((p) => (
                <li key={p.heading} className="border-l-4 border-[#eceae3] pl-6">
                  <h2 className="font-mono text-xs uppercase tracking-[0.14em]">{p.heading}</h2>
                  <p className="mt-3 text-base leading-7 text-[#eceae3]/80">{p.body}</p>
                </li>
              ))}
            </ul>
            <div className="mt-12">
              <Eyebrow>Keep reading</Eyebrow>
              <ul className="mt-4 flex flex-wrap gap-3">
                {a.related.map((r) => <li key={r.href}><Link href={r.href} className="inline-block border-2 border-[#eceae3] px-4 py-2 font-mono text-xs uppercase tracking-[0.12em] transition-colors hover:bg-[#eceae3] hover:text-[#090909]">{r.label}</Link></li>)}
              </ul>
            </div>
            <div className="mt-10"><HeaderAction href={a.link.href}>{a.link.label}</HeaderAction></div>
          </div>
        </div>
      </section>
    </div>
  );
}
