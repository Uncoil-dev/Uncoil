import type { IconName } from "@/components/marketing/feature/feature-icons";

export type Start = { icon: IconName; name: string; title: string; body: string; links: readonly (readonly [label: string, slug: string])[] };

/** The three ways into the docs. The first trace is the one most people need, so it is the highlighted tile. */
export const STARTS: readonly Start[] = [
  { icon: "flag", name: "First trace", title: "Quickstart", body: "Install the SDK, wrap one run and open its trace.", links: [["Quickstart", "quickstart"], ["One-prompt setup", "agent-setup"]] },
  { icon: "code", name: "SDKs", title: "TypeScript and Python", body: "Every option, span type and helper in both SDKs, plus the CLI.", links: [["TypeScript SDK", "typescript"], ["Python SDK", "python"], ["CLI", "cli"]] },
  { icon: "plug", name: "Integrations", title: "Frameworks and providers", body: "Trace the agent framework or model provider you already use.", links: [["Integrations", "integrations"], ["Model providers", "provider-integrations"], ["Claude Code", "claude-code-observability"]] },
];
