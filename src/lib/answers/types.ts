export type Answer = {
  slug: string;
  /** ISO date (YYYY-MM-DD) the answer was last changed; used as the sitemap lastModified. */
  updated?: string;
  /** The question as people type it into a search box. */
  question: string;
  /** Short title used in the page title and hub cards. */
  title: string;
  /** One or two sentences that answer the question straight away. */
  answer: string;
  /** Short points that back the answer up. */
  points: readonly { heading: string; body: string }[];
  /** Optional numbered steps, shown before the points. */
  steps?: readonly { heading: string; body: string }[];
  /** Optional code samples, shown after the steps. */
  code?: readonly { label: string; text: string }[];
  /** Optional small table, shown after the steps. */
  table?: { caption: string; columns: readonly string[]; rows: readonly (readonly string[])[] };
  link: { href: string; label: string };
  related: readonly { href: string; label: string }[];
};
