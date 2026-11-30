import { dataLocations } from "@/lib/data-locations";
import type { Answer } from "../types";

export const keepTracesInEu: Answer = {
  slug: "keep-ai-agent-traces-in-the-eu",
  updated: "2026-11-29",
  question: "Can I keep my AI agent traces in the EU?",
  title: "Keeping AI agent traces in the EU",
  answer:
    "Yes. Uncoil Cloud stores traces on a server it runs in Frankfurt, Germany, and account data in Ireland, on every plan. One part sits outside the EU: spans pass through a US event queue on the way in, after common personal data is redacted. If nothing may leave your own servers, run Uncoil yourself.",
  table: {
    caption: "Where Uncoil Cloud keeps each kind of data",
    columns: ["Data", "Service", "Place"],
    rows: dataLocations.map((row) => [row.what, row.where, row.place]),
  },
  points: [
    { heading: "No Enterprise plan needed", body: "EU storage is the default on Free, Pro and Team. There is no separate region fee." },
    { heading: "What leaves the EU", body: "The event queue runs in the United States, and Stripe handles payments in its own regions. Email, phone, card, SSN and API-key patterns are redacted before spans reach the queue." },
    { heading: "Keep content out entirely", body: "Set UNCOIL_CAPTURE_CONTENT=false where your code runs, and the SDKs send timing, tokens and errors without prompts or answers." },
    { heading: "Full control", body: "The code is MIT licensed. Self-hosting keeps every service on infrastructure you choose." },
  ],
  link: { href: "/security", label: "See every place your data sits" },
  related: [
    { href: "/how-we-work", label: "How we work" },
    { href: "/docs/redaction", label: "Redaction docs" },
    { href: "/docs/self-hosting", label: "Self-hosting guide" },
  ],
};
