import { pageMetadata } from "@/lib/seo";
import { getTool, toolPath } from "@/lib/tools/registry";
import { PromptDiff } from "@/components/marketing/tools/prompt-diff";
import { ToolPage, type Faq, type Step } from "@/components/marketing/tools/tool-page";

const tool = getTool("prompt-diff");

export const metadata = pageMetadata({ title: tool.title, description: tool.description, path: toolPath(tool.slug) });

const steps: Step[] = [
  { title: "Paste both versions", body: "The prompt you run today on the left, the one you want to ship on the right. Nothing leaves your browser." },
  { title: "Check the dropped rules", body: "Lines with must, never, always, don't or only that vanished are listed first, next to the ones that were reworded or added." },
  { title: "See the cost change", body: "Token count before and after, and what the change adds or saves per call and per month on your model." },
];

const faqs: Faq[] = [
  { q: "Why list dropped instructions separately?", a: "A rule that quietly disappears during a rewrite is the most common way a prompt change breaks an agent. It is easy to miss in a long diff, so the tool pulls those lines out for you." },
  { q: "How does it decide a rule was reworded rather than dropped?", a: "It compares the words of each missing rule with the new rules. If enough of them match, it shows the pair as reworded. It is a word match, not a judgement of meaning, so read each pair yourself." },
  { q: "How are tokens and cost counted?", a: "OpenAI models use the real tokenizer. Other model families are scaled estimates. Cost uses public list prices for the prompt plus the reply size you enter." },
  { q: "Is my prompt stored?", a: "No. Both prompts are compared in your browser only." },
  { q: "How do I know if the new prompt actually works better?", a: "Run both on the same inputs and compare the answers, the failures and the cost per run. Uncoil marks when a prompt changed and shows those numbers before and after." },
];

export default function Page() {
  return (
    <ToolPage
      slug={tool.slug}
      title="What changed in that prompt?"
      lede="Paste the old and new version. See every changed word, the instructions that went missing, and what the change costs per call and per month."
      toolEyebrow="No sign-up / runs in your browser"
      toolTitle="Diff two prompts before you ship."
      steps={steps}
      faqs={faqs}
      notes={<p>{"Instructions are found by their wording (must, never, always, don't, do not, only, avoid and similar). A rule written another way will show in the word diff but not in the list, so read the full diff for anything important."}</p>}
    >
      <PromptDiff />
    </ToolPage>
  );
}
