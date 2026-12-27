export type CommandItem = readonly [label: string, href: string];

export type CommandKeyResult = { active: number; navigateTo?: string; close?: boolean };

/** Destinations whose label matches the query, followed by run and session lookups for longer queries, and Ask AI while an AI can answer. */
export function buildCommandItems(query: string, projectId?: string, basePath?: string, aiAnswers = true): CommandItem[] {
  const base = basePath ?? (projectId ? `/dashboard/${projectId}` : "/dashboard");
  const destinations: CommandItem[] = [
    ["Overview", base],
    ["Dashboards", `${base}/dashboards`],
    ["Tracing", `${base}/tracing`],
    ["Runs", `${base}/runs`],
    ["Sessions", `${base}/sessions`],
    ["Users", `${base}/users`],
    ["Alerts", `${base}/alerts`],
    ["Automations", `${base}/automations`],
    ["Search traces", `${base}/search`],
    ["Costs", `${base}/costs`],
    ["Coding agents", `${base}/coding-agents`],
    ["Scores", `${base}/scores`],
    ["Scores analytics", `${base}/scores/analytics`],
    ["Evaluators", `${base}/evaluators`],
    ["Human Annotation", `${base}/human-annotation`],
    ["Evaluation", `${base}/evaluation`],
    ["Evaluation rules", `${base}/evals/rules`],
    ["Prompt Management", `${base}/prompt-management`],
    ["Prompts", `${base}/prompts`],
    ["Playground", `${base}/playground`],
    ["Operations", `${base}/operations`],
    ["Settings", `${base}/settings`],
    ["Quickstart", `${base}/quickstart`],
  ];
  const lookup = query.trim();
  const matches = destinations.filter(([label]) => label.toLowerCase().includes(lookup.toLowerCase()));
  // Text with spaces is a question, not a run or session id, so it only offers Ask AI.
  const isQuestion = /\s/.test(lookup);
  const lookups: CommandItem[] =
    projectId && lookup.length >= 3 && !isQuestion
      ? [
          [`Inspect run “${lookup}”`, `${base}/runs/${encodeURIComponent(lookup)}`],
          [`Open session “${lookup}”`, `${base}/sessions/${encodeURIComponent(lookup)}`],
        ]
      : [];
  const ask: CommandItem[] = aiAnswers && lookup && projectId && !matches.length ? [[`Ask AI: ${lookup}`, askAiHref(base, lookup)]] : [];
  return [...matches, ...lookups, ...ask];
}

/** Moves the highlight with Up and Down (wrapping), opens it on Enter and closes on Escape. */
export function resolveCommandKey(
  key: string,
  active: number,
  items: readonly CommandItem[],
  isComposing = false,
): CommandKeyResult | null {
  if (isComposing) return null;
  const count = items.length;
  if (key === "Escape") return { active, close: true };
  if (!count) return null;
  if (key === "ArrowDown") return { active: (active + 1) % count };
  if (key === "ArrowUp") return { active: (active - 1 + count) % count };
  if (key === "Enter") return { active, navigateTo: items[Math.min(active, count - 1)][1], close: true };
  return null;
}

/** The query is cleared whenever the menu closes, so it reopens empty. */
export function queryAfterOpenChange(open: boolean, query: string): string {
  return open ? query : "";
}

/** Tracing opens the newest trace in Ask AI with this question. */
export function askAiHref(base: string, question: string): string {
  return `${base}/tracing?ask=${encodeURIComponent(question)}`;
}
