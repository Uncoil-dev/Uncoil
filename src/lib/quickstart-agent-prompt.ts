import { UNCOIL_REGIONS, type UncoilRegionId } from "@/lib/regions";

export type QuickstartLang = "python" | "typescript";

/** The prompt the in-app quickstart copies for a coding agent. Mirrors the steps on the agent setup docs page. */
export function buildAgentPrompt({ lang, region, projectId, projectName }: { lang: QuickstartLang; region: UncoilRegionId; projectId: string; projectName?: string }): string {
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
  // The sign-in page lets the person pick any project. A name is typed by people, so it stays quoted on one line.
  const name = projectName?.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, 100);
  const pick = name ? `\n   In the browser I have to choose the project ${JSON.stringify(name)}. Tell me that with the address. If the command then reports another project, stop and tell me.` : "";

  return `Set up Uncoil tracing in this project. Uncoil records every model call and tool call of an AI agent so I can debug it. Follow these steps in order and stop to tell me if one fails.
This project is in the ${regionName} region (UNCOIL_REGION=${region}, host ${hostname}). Do not point the SDK at another host.

1. Look at the project first: which model SDK does it use (openai, Anthropic, LangChain or something else)? Tell me in one line.
2. Install: ${install}
3. Sign me in. Run: ${login}
   It prints a web address and a short code. Show both to me and wait while I approve it in the browser. It writes UNCOIL_API_KEY and UNCOIL_PROJECT_ID into .env.local. Never ask me to paste a key, and never invent or hard-code one.${pick}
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

export type AgentTarget = { id: "claude-code" | "codex" | "cursor" | "grok" | "other"; label: string; where: string };

/** The coding agents the quickstart names, with where to paste the prompt in each. */
export const AGENT_TARGETS: readonly AgentTarget[] = [
  { id: "claude-code", label: "Claude Code", where: "Start Claude Code in your project folder and paste it." },
  { id: "codex", label: "Codex", where: "Start Codex in your project folder, or open the project in the Codex app, and paste it." },
  { id: "cursor", label: "Cursor", where: "Open your project in Cursor, open the Agent chat and paste it." },
  { id: "grok", label: "Grok", where: "Open Grok's coding agent in your project folder and paste it." },
  { id: "other", label: "Other", where: "Any agent that can run commands works, such as Windsurf, Gemini CLI, OpenCode or Copilot. Paste it there." },
];

/**
 * The same prompt as a Markdown file: a heading, the steps as a list, and commands and code in code
 * formatting, so it reads well saved as AGENTS.md-style notes or pasted into a chat that renders Markdown.
 */
export function agentPromptMarkdown(prompt: string): string {
  const [intro, ...rest] = prompt.split("\n");
  const out: string[] = ["# Set up Uncoil tracing", "", intro];
  let code: string[] = [];
  const flush = () => {
    if (!code.length) return;
    out.push("", "   ```", ...code.map((line) => `   ${line}`), "   ```");
    code = [];
  };
  for (const line of rest) {
    if (/^ {5}\S/.test(line)) {
      code.push(line.trim());
      continue;
    }
    flush();
    // Only the numbered steps carry commands. Other lines can hold a project name, which must stay plain text.
    const text = line.replace(/^(\d+\. .*?)Run: (.+)$/, "$1Run: `$2`");
    out.push(text);
  }
  flush();
  return `${out.join("\n")}\n`;
}
