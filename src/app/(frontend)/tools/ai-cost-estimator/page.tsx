import { pageMetadata } from "@/lib/seo";
import { getTool, toolPath } from "@/lib/tools/registry";
import { CostEstimator } from "@/components/marketing/cost-estimator";
import { ToolPage, type Faq, type Step } from "@/components/marketing/tools/tool-page";

const tool = getTool("ai-cost-estimator");

export const metadata = pageMetadata({ title: tool.title, description: tool.description, path: toolPath(tool.slug) });

const steps: Step[] = [
  { title: "Describe your traffic", body: "Enter runs per day, model calls per run, how many runs finish, and how many get repeated." },
  { title: "Add tokens and prices", body: "Pick a model size to start, then type the token counts and the rates from your own provider bill." },
  { title: "Read the three numbers", body: "See the cost per run, per finished task and per month, and which change saves the most." },
];

const faqs: Faq[] = [
  { q: "How is the monthly cost worked out?", a: "Each model call costs its input tokens times the input price plus its output tokens times the output price. That is multiplied by the calls per run, repeated for the share of runs that retry, then multiplied by runs per day and 30 days." },
  { q: "Where do the example prices come from?", a: "They are round numbers for a small, a mid and a frontier model, so the page works out of the box. They are not a provider price list. Type the rates from your own provider bill." },
  { q: "Why is cost per finished task higher than cost per run?", a: "Runs that fail still spend tokens. Dividing the total by only the runs that succeed shows what a delivered result really costs." },
  { q: "Does this page store my numbers?", a: "No. The maths runs in your browser. The copy link button puts your numbers in the web address so you can share them, and nothing is saved on our side." },
  { q: "How accurate is it?", a: "It is as accurate as your inputs. Real agents vary run to run, so treat the result as a planning range and check it against measured spend once you have traces." },
];

export default function CostEstimatorPage() {
  return (
    <ToolPage
      slug={tool.slug}
      title="What will your agent cost?"
      lede="Type in your traffic and token counts. See the cost per run, per finished task and per month, and which change saves the most."
      toolEyebrow="No sign-up / runs in your browser"
      toolTitle="Plan the bill before it arrives."
      steps={steps}
      faqs={faqs}
      notes={<p>Example rates are round numbers, not a provider price list. The estimate is as accurate as the inputs you type.</p>}
    >
      <CostEstimator />
    </ToolPage>
  );
}
