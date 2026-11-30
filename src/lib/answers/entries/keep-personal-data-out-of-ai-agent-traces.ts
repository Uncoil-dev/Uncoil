import type { Answer } from "../types";

export const keepPersonalDataOutOfTraces: Answer = {
  slug: "keep-personal-data-out-of-ai-agent-traces",
  question: "How do I keep prompts and personal data out of my agent traces?",
  title: "Keeping personal data out of agent traces",
  answer:
    "Mask values before they leave your app, record fewer runs, then check what was stored. The SDKs mask emails, phone numbers, card numbers and common secrets before sending, and Uncoil masks emails, phones, cards, API keys and SSNs again before a span is stored. Both layers are pattern based, so they do not catch everything.",
  steps: [
    {
      heading: "Redact before sending",
      body: "The SDK masks common secret shapes always, and emails, phone numbers and card numbers unless you set pii to false. Add your own patterns or a cleaning function with the redact option for identifiers specific to your product.",
    },
    {
      heading: "Record fewer runs",
      body: "Set sampleRate (sample_rate in Python) below 1 to record only that share of runs. Spans that report an error are still kept unless you set keepErrors (keep_errors) to false.",
    },
    {
      heading: "Check what was stored",
      body: "Send a test trace with placeholder values and look at how it appears in the trace viewer. Review a few traces after changing the project rule list, since broad rules can match long numeric values.",
    },
  ],
  code: [
    {
      label: "TypeScript",
      text: `const uncoil = new UncoilClient({
  apiKey: process.env.UNCOIL_API_KEY,
  redact: {
    patterns: ["order-12345", /ticket-\\d+/],
    replacement: "[hidden]",
  },
});`,
    },
    {
      label: "Python",
      text: `uncoil = UncoilClient(
    redact={
        "patterns": ["order-12345"],
        "replacement": "[hidden]",
    },
)`,
    },
  ],
  points: [
    { heading: "Two layers", body: "The SDK redacts in your application. Ingestion redacts again on Uncoil before storage, using a project switch and five rules: email, phone, credit_card, api_key and ssn." },
    { heading: "What it does not catch", body: "Names, addresses and free-form personal details are not detected by any built-in rule. Redaction also does not clean your own application logs." },
    { heading: "Keep metadata shallow", body: "Metadata is redacted up to 8 levels of nesting. Deeper objects are copied as they are, so put free text in a span input or output." },
  ],
  link: { href: "/docs/redaction", label: "Read the redaction docs" },
  related: [
    { href: "/security", label: "Security" },
    { href: "/answers/keep-ai-agent-traces-in-the-eu", label: "Keep traces in the EU" },
  ],
};
