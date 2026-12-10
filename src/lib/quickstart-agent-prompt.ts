import { UNCOIL_REGIONS, type UncoilRegionId } from "@/lib/regions";

export type QuickstartLang = "python" | "typescript";

/** The prompt the in-app quickstart copies for a coding agent. Mirrors the steps on the agent setup docs page. */
export function buildAgentPrompt({ lang, region, projectId }: { lang: QuickstartLang; region: UncoilRegionId; projectId: string }): string {
  const python = lang === "python";
  const loginCommand = python ? "uncoil login" : "npx @uncoil.dev/sdk login";
  const login = `${loginCommand}${region === "us" ? " --region us" : ""}`;
  const install = python
    ? "pip install uncoil-sdk (use the project's own tool, such as uv or poetry, if it has one)"
    : "npm install @uncoil.dev/sdk (use the project's own package manager: npm, pnpm, yarn or bun)";
  const tracing = python
    ? "Call uncoil.init() once at startup, before the first model call:\n     import uncoil\n     uncoil.init()"
    : 'Call init() once at startup, before the first model call:\n     import { init } from "@uncoil.dev/sdk";\n     await init().ready;';
  const loadKey = python ? "" : " Next.js and Vite load .env.local on their own. For plain Node run scripts with: node --env-file=.env.local <file>.";
  const doctor = python ? "uncoil doctor" : "npx @uncoil.dev/sdk doctor";
  const doctorPass = 'It must name the project under "Traces will land in" and send one test trace.';
  const traceUrl = `${UNCOIL_REGIONS[region].origin}/dashboard/${projectId}/tracing`;

  const { name: regionName, hostname } = UNCOIL_REGIONS[region];

  return `Set up Uncoil tracing in this project. Uncoil records every model call and tool call of an AI agent so I can debug it. Follow these steps in order and stop to tell me if one fails.
This project is in the ${regionName} region (UNCOIL_REGION=${region}, host ${hostname}). Do not point the SDK at another host.

1. Look at the project first: which model SDK does it use (openai, Anthropic, LangChain or something else)? Tell me in one line.
2. Install: ${install}
3. Sign me in. Run: ${login}
   It prints a web address and a short code. Show both to me and wait while I approve it in the browser. It writes UNCOIL_API_KEY and UNCOIL_PROJECT_ID into .env.local. Never ask me to paste a key, and never invent or hard-code one.
4. Check that .env.local is in .gitignore. Never print or commit it.${loadKey}
5. Add tracing. ${tracing}
   Do not add it twice. Never put the key in browser or client code.
6. Check the setup. Run: ${doctor}
   ${doctorPass} If it fails, fix the cause and run it again.
7. Run the agent once for real, then tell me which files you changed and give me this link to see the trace: ${traceUrl}`;
}

export type AgentLink = { id: "claude-code" | "cursor"; label: string; href: string };

/**
 * Links that open a coding agent with the setup prompt already typed in; the person still presses
 * Enter. Claude Code takes at most 5,000 prompt characters and Cursor 10,000 URL characters, so a
 * button is left out when the prompt would not fit (Copy still works). Keys never go into a URL.
 */
export function agentLinks(prompt: string): AgentLink[] {
  const text = prompt.replace(/uncoil_sk_\S+/g, "<key from .env.local>");
  const links: AgentLink[] = [];
  if (text.length <= 5000) {
    links.push({ id: "claude-code", label: "Open Claude Code", href: `claude-cli://open?q=${encodeURIComponent(text)}` });
  }
  const cursor = `https://cursor.com/link/prompt?text=${encodeURIComponent(text)}`;
  if (cursor.length <= 10_000) links.push({ id: "cursor", label: "Open Cursor", href: cursor });
  return links;
}
