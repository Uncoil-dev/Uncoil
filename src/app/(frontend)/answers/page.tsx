import { pageMetadata, breadcrumbJsonLd, itemListJsonLd, jsonLdString } from "@/lib/seo";
import { AnswersTop, NotListed } from "@/components/marketing/answers/answers-hub";
import { answers } from "@/lib/answers";

export const metadata = pageMetadata({
  title: "Questions about tracing AI agents, answered",
  description: "Straight answers to common questions about tracing AI agents, catching failures, OpenTelemetry, cost and tool calls, with links to the docs.",
  path: "/answers",
});

export default function AnswersPage() {
  return (
    <div className="overflow-x-clip">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString([breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Answers", path: "/answers" }]), itemListJsonLd("AI agent observability answers", answers.map((a) => ({ name: a.question, path: `/answers/${a.slug}` })))]) }} />
      <AnswersTop />
      <NotListed />
    </div>
  );
}
