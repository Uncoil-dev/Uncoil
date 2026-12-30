import { IDEAS_BOARD_URL } from "@/lib/community";

export type HelpItem = { id: string; title: string; hint: string; href: string };

const SUPPORT_MAIL = "admin@uncoil.dev";

/** Where the dashboard help panel sends people: questions by email, docs and the ideas board. */
export function helpItems(marketingOrigin: string, projectId?: string): HelpItem[] {
  const subject = encodeURIComponent(projectId ? `Help with project ${projectId}` : "Help with Uncoil");
  return [
    { id: "email", title: "Email support", hint: "A person replies, usually within a day", href: `mailto:${SUPPORT_MAIL}?subject=${subject}` },
    { id: "docs", title: "Read the docs", hint: "Setup, SDKs and guides", href: `${marketingOrigin}/docs` },
    { id: "ideas", title: "Request a feature", hint: "Vote on the ideas board", href: IDEAS_BOARD_URL },
  ];
}
