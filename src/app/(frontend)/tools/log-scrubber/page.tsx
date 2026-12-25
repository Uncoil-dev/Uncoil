import { pageMetadata } from "@/lib/seo";
import { getTool, toolPath } from "@/lib/tools/registry";
import { LogScrubber } from "@/components/marketing/tools/log-scrubber";
import { ToolPage, type Faq, type Step } from "@/components/marketing/tools/tool-page";

const tool = getTool("log-scrubber");

export const metadata = pageMetadata({ title: tool.title, description: tool.description, path: toolPath(tool.slug) });

const steps: Step[] = [
  { title: "Paste the text", body: "A prompt, a trace, a log or an error message you are about to share." },
  { title: "See what leaks", body: "Keys and secrets are marked in yellow, personal data in cream, with a count for each kind." },
  { title: "Copy the safe version", body: "Pick labels or stars, keep any kind you need, then copy or download." },
];

const faqs: Faq[] = [
  { q: "What does it find?", a: "OpenAI, Anthropic, AWS, GitHub, Stripe, Google, Slack and Uncoil keys, JWTs, private key blocks, passwords and secrets after names like password, token or api_key, bearer tokens, passwords inside connection URLs, long random-looking tokens, emails, phone numbers, card numbers that pass the card checksum, and IPv4 addresses." },
  { q: "Is my text sent anywhere?", a: "No. Everything runs in your browser. Nothing you paste is uploaded or saved." },
  { q: "Why does the same email get the same label?", a: "So the safe copy still makes sense. If jane@acme.io shows up three times, all three become [EMAIL_1], and a second address becomes [EMAIL_2]. You can still follow who did what without seeing who it was." },
  { q: "Will it flag normal trace data?", a: "It is built not to. Run ids, trace ids, commit hashes, timestamps, token counts, version numbers and localhost addresses are left alone, and card numbers must pass the checksum card networks use." },
  { q: "How do I keep this data out of my traces for good?", a: "Uncoil's SDK masks emails, card numbers, many phone number formats and common key formats in prompts and answers, inside your app, before a trace is sent. Add your own patterns for anything else." },
];

export default function Page() {
  return (
    <ToolPage
      slug={tool.slug}
      title="Scrub that log before you share it."
      lede="Paste a prompt, trace or log. See the API keys, passwords, emails, phone and card numbers it finds, and get a safer copy to share."
      toolEyebrow="No sign-up / runs in your browser"
      toolTitle="Find what leaks. Share what is safe."
      steps={steps}
      faqs={faqs}
      notes={<p>{"This catches the common shapes of secrets and personal data, not every one. Names, street addresses and free-text details are not checked, so read the safe copy once before you post it. If a real key was in the text, treat it as leaked and rotate it."}</p>}
    >
      <LogScrubber />
    </ToolPage>
  );
}
