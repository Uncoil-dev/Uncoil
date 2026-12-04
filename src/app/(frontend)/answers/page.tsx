import { pageMetadata, breadcrumbJsonLd, itemListJsonLd, jsonLdString } from "@/lib/seo";
import { PageHeader } from "@/components/marketing/page-header";
import { SlotsScene } from "@/components/marketing/directory/scenes";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { answers } from "@/lib/answers";
import { AnswerFinder } from "@/components/marketing/answers/answer-finder";
import { SampleAnswer } from "@/components/marketing/answers/sample-answer";

const sample = answers.find((a) => a.slug === "trace-llm-calls-without-a-proxy");

export const metadata = pageMetadata({
  title: "Questions about tracing AI agents, answered",
  description: "Straight answers to common questions about tracing AI agents, catching failures, OpenTelemetry, cost and tool calls, with links to the docs.",
  path: "/answers",
});

export default function AnswersPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Answers", path: "/answers" }]), itemListJsonLd("AI agent observability answers", answers.map((a) => ({ name: a.question, path: `/answers/${a.slug}` })))]) }} />
      <PageHeader eyebrow="Reference / answers" title="Questions, answered" lede="The questions teams ask when an AI agent breaks, costs too much or cannot be explained. Each answer is short and links to the docs." scene={<SlotsScene />}>
        <HeaderAction href="/docs/quickstart">Send your first trace</HeaderAction>
        <HeaderAction href="/blog/ai-agent-observability-complete-guide" kind="secondary">Read the guide</HeaderAction>
      </PageHeader>
      <AnswerFinder list={answers} />
      {sample && <SampleAnswer answer={sample} />}
    </div>
  );
}
