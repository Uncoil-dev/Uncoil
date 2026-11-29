// "Is this for me?": a comparison of three kinds of tool, never of named products. The Uncoil
// column is written only from things the repo states; its backing is named in the comment on each
// row. The other two columns describe what the category usually does, and the page says so.

import { plans } from "../../../lib/pricing-plans.ts";

const [free, pro] = [plans.find((p) => p.id === "free")!, plans.find((p) => p.id === "pro")!];

export const FIT_COLUMNS = ["Plain logs", "Uncoil", "A full observability suite"] as const;

export type FitRow = { label: string; cells: readonly [string, string, string] };

export const FIT_ROWS: readonly FitRow[] = [
  {
    // Backing: the home page's own trace view (product-view.tsx), src/lib/trace-diff.ts.
    label: "See the failing step",
    cells: ["You read the lines and match the failure to a step by hand.", "The run is drawn step by step and the failed step is marked.", "Traces of services; how well model calls and prompts show depends on the setup."],
  },
  {
    // Backing: docs/costs.mdoc ("Uncoil never guesses a price"), src/lib/ask-ai.ts for the question.
    label: "See cost per step",
    cells: ["Only if you write the cost into the log yourself.", "On every model call and rolled up per run, from the tokens recorded and your own rates.", "Usually per request or per service; per model call depends on the tool."],
  },
  {
    // Backing: src/components/marketing/home/setup.tsx copy ("About five minutes"), prompt.ts.
    label: "Time to a first trace",
    cells: ["Nothing to install, but you write the log lines.", "About five minutes: one prompt in your coding agent, or one init() call.", "Usually longer: agents, configuration and dashboards to set up first."],
  },
  {
    // Backing: src/lib/pricing-plans.ts.
    label: "Price to start",
    cells: ["Free, plus storage and your time.", `Free with ${free.spans} spans a month and no card. Pro is $${pro.monthly} a month.`, "Usually per host, seat or volume, and often a sales call at larger sizes."],
  },
  {
    // Backing: src/lib/how-we-work.ts (data locations, export and deletion, MIT), docs/export.mdoc.
    label: "Your data",
    cells: ["Wherever you ship it.", "Stored in Frankfurt, Germany. Download a project as JSON or delete it any time. The code is MIT.", "In the vendor's cloud, in a region they pick from."],
  },
  {
    // Backing: src/lib/how-we-work.ts (notDoing), docs/self-hosting.mdoc.
    label: "What it does not do",
    cells: ["It does not group lines into a run, or tell a retry from a first try.", "It does not watch servers, databases or uptime. It reads agent runs.", "Agent runs are one signal among many, so the agent view is rarely the focus."],
  },
];

/** Three short lines about who should look elsewhere. Backing: src/lib/how-we-work.ts and docs/self-hosting.mdoc. */
export const NOT_FOR_YOU: readonly string[] = [
  "You need to watch servers, databases or uptime. Uncoil reads agent runs, not infrastructure.",
  "You need a managed on-premises install. You can self-host the open-source code, but that means running its four services yourself.",
  "You need end-to-end EU data residency. Queued span events pass through a queue in the United States.",
];
