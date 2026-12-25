import { pageMetadata } from "@/lib/seo";
import { getTool, toolPath } from "@/lib/tools/registry";
import { PRICES_CHECKED_LABEL } from "@/lib/tools/models";
import { SessionCost } from "@/components/marketing/tools/session-cost";
import { ToolPage, type Faq, type Step } from "@/components/marketing/tools/tool-page";

const tool = getTool("claude-code-cost");

export const metadata = pageMetadata({ title: tool.title, description: tool.description, path: toolPath(tool.slug) });

const steps: Step[] = [
  { title: "Find the session file", body: "Claude Code keeps one per session in .claude/projects in your home folder. Codex keeps them in .codex/sessions, sorted by date." },
  { title: "Open it here", body: "Pick one or more session files. They are read in your browser and never uploaded." },
  { title: "See where it went", body: "Cost for every prompt, the models and tools it used, cache hits and failed tool calls." },
];

const faqs: Faq[] = [
  { q: "I pay a flat monthly plan. Why show API prices?", a: "On a Claude or ChatGPT plan you pay a fixed fee, so this shows what the same work would cost through the API. It is the fairest way to compare sessions, spot the expensive habits, and decide whether a plan or the API is cheaper for you." },
  { q: "Where are my session files on Windows?", a: "Claude Code: C:\\Users\\<you>\\.claude\\projects, one folder per project. Codex: C:\\Users\\<you>\\.codex\\sessions. Both folders are hidden by default, so paste the path into the file picker." },
  { q: "How are cache reads and writes priced?", a: "Cache reads use each model's cached input price. Cache writes cost 1.25 times the input price on Claude models and on OpenAI models from GPT-5.6 on, and 2 times when Claude keeps them for an hour. Codex counts cached tokens inside its input count, so they are split out and never counted twice. A Claude call in fast mode costs twice as much, cached tokens included." },
  { q: "What if my model is not in your price list?", a: "Its calls are listed but not added to the cost, and the summary says how many were left out. A name that starts like a listed model is priced as that model, and the Models table shows which." },
  { q: "Why does Claude Code show a higher total?", a: "Subagents and conversation summaries (/compact) are saved in a folder next to the session file, with the same name. Open the session first, then the .jsonl files in subagents and calls.jsonl.record in subagents/model-calls, and they are added to it. The calls behind web searches and session titles are not saved. When Claude Code wrote down its own total, the page says how much is missing." },
  { q: "Is my session sent anywhere?", a: "No. The file is read by your browser and nothing leaves the page. Session files hold your code and prompts, so treat them as private when you share results." },
];

export default function Page() {
  return (
    <ToolPage
      slug={tool.slug}
      title="What did that coding session cost?"
      lede="Open a Claude Code or Codex session file and see the cost of every prompt, which models and tools it used, and where the tokens went."
      toolEyebrow="No sign-up / runs in your browser"
      toolTitle="Every prompt, priced."
      steps={steps}
      faqs={faqs}
      notes={<p>{`Costs use public API list prices checked ${PRICES_CHECKED_LABEL}, not your plan's flat fee. Model names in the file are matched to the closest listed model, for example a dated or "-codex" version is priced as its base model, and each one is shown in the Models table. Calls with a very long prompt use the higher rate some models charge for them. Batch and priority pricing are not included.`}</p>}
    >
      <SessionCost />
    </ToolPage>
  );
}
