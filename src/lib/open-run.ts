/** The run whose detail panel is open right now, shared with the Assistant so a new chat can be about it. */

export type OpenRun = {
  projectId: string;
  id: string;
  name: string;
  /** True when a step failed and nothing later recovered it, or the run itself is marked failed. */
  failed: boolean;
  /** Name of the first step that failed, when there is one. */
  failedStep?: string;
};

let current: OpenRun | null = null;
const listeners = new Set<() => void>();

export function getOpenRun() { return current; }

/** Marks a run as open and returns the cleanup. Closing one run never clears a run opened after it. */
export function setOpenRun(run: OpenRun) {
  current = run;
  listeners.forEach((listener) => listener());
  return () => {
    if (current !== run) return;
    current = null;
    listeners.forEach((listener) => listener());
  };
}

export function subscribeOpenRun(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function sameRun(a: Pick<OpenRun, "projectId" | "id"> | null | undefined, b: Pick<OpenRun, "projectId" | "id"> | null | undefined) {
  return Boolean(a && b && a.projectId === b.projectId && a.id === b.id);
}

/** A run saved with a chat in this browser, or null when what was saved is not one. */
export function readSavedRun(value: unknown): OpenRun | null {
  const run = value as Partial<OpenRun> | null | undefined;
  if (typeof run?.projectId !== "string" || typeof run.id !== "string" || !run.projectId || !run.id) return null;
  return { projectId: run.projectId, id: run.id, name: typeof run.name === "string" ? run.name : "Run", failed: run.failed === true, failedStep: typeof run.failedStep === "string" ? run.failedStep : undefined };
}

/** Questions offered at the start of a chat about a run. A failed run gets questions about the failure. */
export function runQuestions(run: Pick<OpenRun, "failed" | "failedStep">): Array<{ id: "why" | "before" | "fix" | "done" | "summary" | "slow" | "cost" | "check"; title: string; sub: string; prompt: string }> {
  if (run.failed) return [
    { id: "why", title: "Why did this run fail?", sub: run.failedStep ? `It stopped at ${run.failedStep}` : "What broke, in plain words", prompt: "Why did this run fail?" },
    { id: "before", title: "What happened before the error?", sub: "The steps that led up to it", prompt: "What happened in this run before the error?" },
    { id: "fix", title: "How do I fix it?", sub: "The one change to make first", prompt: "How do I fix this? Give me the one change to make first." },
    { id: "done", title: "Did anything go through?", sub: "Payments, emails or edits already made", prompt: "Did this run already change anything, such as a payment, an email or a saved record, before it failed?" },
  ];
  return [
    { id: "summary", title: "What did this run do?", sub: "The steps in plain words", prompt: "What did this run do?" },
    { id: "check", title: "Does the answer hold up?", sub: "Compare it with what the tools returned", prompt: "Does the final answer in this run match what the tools returned?" },
    { id: "slow", title: "Which step was slowest?", sub: "Where the time went", prompt: "Which step in this run was slowest?" },
    { id: "cost", title: "Where did the cost go?", sub: "The most expensive calls", prompt: "Where did most of the cost of this run come from?" },
  ];
}
