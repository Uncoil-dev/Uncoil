import type { ToolEntry } from "../../../lib/tools/registry.ts";

/** The four jobs a visitor arrives with, in the order they usually hit them. */
export const JOBS: readonly { group: ToolEntry["group"]; question: string; line: string }[] = [
  { group: "Debug", question: "My agent broke.", line: "Find the step that failed." },
  { group: "Cost", question: "What will this cost?", line: "Count, compare and plan the bill." },
  { group: "Build", question: "Will it hold up?", line: "Check the setup before you ship it." },
  { group: "Live", question: "Is it them or me?", line: "See if a provider is down." },
];
