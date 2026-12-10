import { FIT_CALL_HREF } from "@/components/marketing/contact/contact-data";
import { IDEAS_BOARD_URL } from "@/lib/community";

export type HelpItem = { id: string; title: string; hint: string; href: string };

const SUPPORT_MAIL = "admin@uncoil.dev";

/** Where the dashboard help panel sends people: questions by email, a 20-minute call, docs and the ideas board. */
export function helpItems(marketingOrigin: string, projectId?: string): HelpItem[] {
  const subject = encodeURIComponent(projectId ? `Help with project ${projectId}` : "Help with Uncoil");
  return [
    { id: "email", title: "Email support", hint: "A person replies, usually within a day", href: `mailto:${SUPPORT_MAIL}?subject=${subject}` },
    { id: "call", title: "Book a call", hint: "20 minutes, free", href: FIT_CALL_HREF },
    { id: "docs", title: "Read the docs", hint: "Setup, SDKs and guides", href: `${marketingOrigin}/docs` },
    { id: "ideas", title: "Request a feature", hint: "Vote on the ideas board", href: IDEAS_BOARD_URL },
  ];
}
