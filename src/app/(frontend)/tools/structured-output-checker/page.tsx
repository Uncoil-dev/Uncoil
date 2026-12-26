import { pageMetadata } from "@/lib/seo";
import { getTool, toolPath } from "@/lib/tools/registry";
import { SchemaChecker } from "@/components/marketing/tools/schema-checker";
import { ToolPage, type Faq, type Step } from "@/components/marketing/tools/tool-page";

const tool = getTool("structured-output-checker");

export const metadata = pageMetadata({ title: tool.title, description: tool.description, path: toolPath(tool.slug) });

const steps: Step[] = [
  { title: "Paste your schema", body: "A plain JSON schema, or the whole request with response_format, output_config.format or responseJsonSchema." },
  { title: "See who refuses it", body: "OpenAI strict mode, Anthropic structured outputs and Gemini side by side, with the reason and line for each problem." },
  { title: "Copy the fixed version", body: "One schema built to follow all three providers' rules. Limits that had to go are written into the description so the model still sees them." },
];

const faqs: Faq[] = [
  { q: "Why does one schema work on Gemini but fail on OpenAI?", a: "Gemini ignores keywords it does not support, so a loose schema still goes through. OpenAI strict mode refuses it unless every object sets additionalProperties to false and lists every field as required." },
  { q: "How do I make a field optional in strict mode?", a: "List it in required anyway and let it be null, for example \"type\": [\"string\", \"null\"]. The fixed copy does this for you." },
  { q: "Why were my minimum and maxLength removed?", a: "Anthropic refuses number and length limits, so a schema for all three cannot keep them. The fixed copy moves them into the field's description; check them in your code too." },
  { q: "Can a schema refer to itself?", a: "OpenAI and Gemini accept recursive schemas through $ref. Anthropic does not, so the checker flags it and you flatten it to a fixed depth by hand." },
  { q: "Does my schema leave the page?", a: "No. Everything is checked in your browser." },
];

export default function Page() {
  return (
    <ToolPage
      slug={tool.slug}
      title="Will every model accept your schema?"
      lede="Paste the JSON schema you use for structured output. See which providers refuse it and why, then copy one version that works on all three."
      toolEyebrow="No sign-up / OpenAI, Anthropic, Gemini"
      toolTitle="One schema, three providers."
      steps={steps}
      faqs={faqs}
      notes={<p>{"Rules come from each provider's structured output documentation, which changes often. A pass here means the schema follows the documented rules; very large schemas can still hit a provider's internal size limits."}</p>}
    >
      <SchemaChecker />
    </ToolPage>
  );
}
