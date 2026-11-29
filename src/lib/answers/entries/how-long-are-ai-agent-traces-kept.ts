import { BACKUP_DAYS, retentionRows } from "@/lib/data-locations";
import type { Answer } from "../types";

export const traceRetention: Answer = {
  slug: "how-long-are-ai-agent-traces-kept",
  question: "How long are AI agent traces kept?",
  title: "How long agent traces are kept",
  answer:
    "It depends on the plan: Uncoil keeps traces for a fixed number of days, then deletes older ones once a day. A project admin can choose a shorter window in project settings, but never a longer one than the plan allows.",
  table: {
    caption: "Trace history per plan",
    columns: ["Plan", "Traces kept for"],
    rows: retentionRows.map(([plan, days]) => [plan, `${days} days`]),
  },
  points: [
    { heading: "What is deleted", body: "Runs and their steps older than the window, with their inputs and outputs." },
    { heading: "Backups", body: `Nightly backups roll off within ${BACKUP_DAYS} days, so deleted traces do not live on in a copy.` },
    { heading: "Keep what matters", body: "Download a project's data as JSON before it ages out, or, on Pro and Team, add important runs to a dataset for tests." },
    { heading: "Choosing a window", body: "A month of history covers most debugging and release comparisons. Keep less if your traces hold personal data you do not need." },
  ],
  link: { href: "/security#deletion", label: "How deletion works" },
  related: [
    { href: "/pricing", label: "Pricing" },
    { href: "/docs/export", label: "Export docs" },
    { href: "/docs/datasets", label: "Datasets docs" },
  ],
};
