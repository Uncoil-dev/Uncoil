import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { answers, answerFaqJsonLd, answerMetadata } from "@/lib/answers";
import { AnswerDetail, AnswerTop, MoreAnswers } from "@/components/marketing/answers/answer-body";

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
      <AnswerTop a={a} />
      <AnswerDetail a={a} />
      <MoreAnswers slug={a.slug} />
    </div>
  );
}
