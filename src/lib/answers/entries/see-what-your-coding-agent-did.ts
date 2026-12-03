import type { Answer } from "../types";

export const codingAgentTraces: Answer = {
  slug: "see-what-your-coding-agent-did",
  updated: "2026-12-03",
  question: "How do I see what my coding agent did and what it cost?",
  title: "Seeing what a coding agent did",
  answer:
    "Install the Uncoil tracing plugin for Claude Code, Codex or OpenCode and set your project key. Each finished turn becomes a trace with the model call, every tool call and its errors, token use and the answer, so you can replay a session step by step.",
  steps: [
    { heading: "Make a project for coding sessions", body: "Create a separate Uncoil project and copy its key, so coding sessions do not mix with your app's traces." },
    { heading: "Install the plugin", body: "Claude Code: add the Uncoil-dev/skill marketplace and install uncoil-tracing. Codex: add the same marketplace and enable the plugin. OpenCode: copy one plugin file into its plugins folder." },
    { heading: "Set the key and restart", body: "Set UNCOIL_API_KEY where the agent runs, then restart it. In Codex, trust the Uncoil Stop hook first; nothing is sent before that." },
    { heading: "Open the traces", body: "Runs carry a claude-code, codex or opencode tag, and turns from one session group into one conversation." },
  ],
  points: [
    { heading: "What it costs", body: "Token use is on every turn, so you can see which sessions and tasks burn the most." },
    { heading: "It never blocks the agent", body: "If Uncoil cannot be reached, the turn is sent later and the agent keeps working." },
    { heading: "What gets sent", body: "Prompts, answers and tool output are sent, after obvious secrets are removed and emails, phone numbers and card numbers are masked. Do not trace sessions you do not want stored." },
  ],
  link: { href: "/docs/coding-agent-plugins", label: "Read the plugin setup" },
  related: [
    { href: "/docs/claude-code-observability", label: "Trace Claude Code sessions" },
    { href: "/docs/claude-plugin", label: "Plugin for Claude Code and Cursor" },
    { href: "/docs/redaction", label: "Redaction docs" },
    { href: "/product/cost-dashboard", label: "Cost dashboard" },
  ],
};
