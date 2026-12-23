import { getUncoilRegion, ownOrigin, type UncoilRegionId } from "@/lib/regions";

export type QuickstartLang = "python" | "typescript";

/** The prompt the in-app quickstart copies for a coding agent. Mirrors the steps on the agent setup docs page. */
export function buildAgentPrompt({ lang, region, projectId, projectName }: { lang: QuickstartLang; region: UncoilRegionId; projectId: string; projectName?: string }): string {
  const python = lang === "python";
  const loginCommand = python ? "uncoil login" : "npx @uncoil.dev/sdk login";
  const login = `${loginCommand}${ownOrigin() ? ` --host ${ownOrigin()}` : region === "us" ? " --region us" : ""}`;
  const install = python
    ? "pip install \"uncoil-sdk[login]\" (in the project's own virtual environment, with its own tool, such as uv or poetry, if it has one). Add uncoil-sdk to requirements.txt or pyproject.toml."
    : "npm install @uncoil.dev/sdk (use the project's own package manager: npm, pnpm, yarn or bun)";
  const tracing = python
    ? "Call uncoil.init() once at startup, before the first model call:\n     import uncoil\n     uncoil.init()"
    : 'Call init() once at startup, before the first model call. With the Vercel AI SDK or plain fetch skip this step, since init() does not see those calls:\n     import { init } from "@uncoil.dev/sdk";\n     await init().ready;';
  const loadKey = python ? "" : " Next.js and Vite load .env.local on their own. For plain Node run scripts with: node --env-file=.env.local <file>.";
  const doctor = python ? "uncoil doctor" : "npx @uncoil.dev/sdk doctor";
  const doctorPass = 'It must name the project under "Traces will land in". Its test trace is not my agent, so a pass does not finish the setup.';
  const runs = `${python ? "uncoil" : "npx @uncoil.dev/sdk"} runs --since 30m --json`;
  // init() alone records each model call as its own run, which splits one agent run and leaves its tools out.
  const routes = python
    ? [
        '- My own loop with openai or Anthropic: put @uncoil.trace_agent(name="my-agent") on the function that runs the agent, and run each tool inside: with uncoil.span("tool_name", type="tool", input=args) as step: and call step.set_output(result) in it.',
        "- LangChain or LangGraph: uncoil.init() already groups the run. Change nothing.",
        "- OpenAI Agents SDK: remove uncoil.init() and call add_trace_processor(uncoil.openai_agents_processor()) once at startup, so no call is recorded twice.",
      ]
    : [
        '- My own loop with openai or Anthropic: wrap the function that runs the agent with traceAgent(fn, { name: "my-agent" }), and run each tool with span("tool_name", fn, { type: "tool", input: args }).',
        "- Vercel AI SDK: wrap the model with wrapLanguageModel({ model, middleware: uncoilMiddleware() }), the tools with traceTools(tools), and the agent function with traceAgent.",
        "- LangChain or LangGraph: remove init() and pass callbacks: [new UncoilLangGraphHandler()] when you invoke it, so no call is recorded twice.",
        "- OpenAI Agents SDK: remove init() and call addTraceProcessor(new UncoilTracingProcessor()) once at startup, so no call is recorded twice.",
      ];
  // The options are fixed when the function is wrapped, so an id that changes per request needs a wrap per request.
  const perRequest = python
    ? 'uncoil.trace_agent(client=client, name="my-agent", end_user_id=customer_id, session_id=chat_id)(run_agent)(question), with one client = uncoil.UncoilClient() made at startup'
    : 'traceAgent(runAgent, { name: "my-agent", endUserId: customerId, sessionId: chatId })(question)';
  const traceUrl = `${getUncoilRegion(region).origin}/dashboard/${projectId}/tracing`;

  const { name: regionName, hostname } = getUncoilRegion(region);
  // The sign-in page lets the person pick any project. A name is typed by people, so it stays quoted on one line.
  const name = projectName?.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, 100);
  const pick = name ? `\n   In the browser I have to choose the project ${JSON.stringify(name)}. Tell me that with the address. If the command then reports another project, stop and tell me.` : "";

  return `Set up Uncoil tracing in this project. Uncoil records every model call and tool call of an AI agent so I can debug it. Follow these steps in order and stop to tell me if one fails.
This project is in the ${regionName} region (UNCOIL_REGION=${region}, host ${hostname}). Do not point the SDK at another host.

1. Look at the project first: which model SDK does it use (openai, Anthropic, Vercel AI SDK, LangGraph, OpenAI Agents SDK or something else)? Tell me in one line.
2. Install: ${install}
3. Sign me in. Run: ${login}
   It prints a web address and a short code. Show both to me and wait while I approve it in the browser. The command waits for me, so run it in the background. If its code runs out first, run it again. It writes UNCOIL_API_KEY and UNCOIL_PROJECT_ID into .env.local. Never ask me to paste a key, and never invent or hard-code one.${ownOrigin() ? ` Then add UNCOIL_HOST=${ownOrigin()} to .env.local yourself.` : ""}${pick}
4. Check that .env.local is in .gitignore. Never print or commit it.${loadKey}
5. Add tracing. ${tracing}
   Never put the key in browser or client code.
6. Make one agent run show up as one run with its tool calls. Use the line that fits this project:
   ${routes.join("\n   ")}
   - Another model library, such as LiteLLM, or plain ${python ? "requests" : "fetch"}: init() does not see those calls. Do the same as for my own loop, and run each model call inside a span with type "llm" too. Set its model and tokens from the reply, or the cost is missing: ${python ? "step.set(model=..., input_tokens=..., output_tokens=...)" : "step.set({ model, inputTokens, outputTokens })"}
   - If the app serves many customers or chats and you traced the agent function yourself, remove that ${python ? "decorator" : "wrap"} and wrap the function at each call instead, with ids the app already has (never an email or a name): ${perRequest}
   - Another agent framework: follow https://www.uncoil.dev/docs/provider-integrations
7. Run the agent once for real, on a task that uses a tool. Ask me first if that could send a message, spend money or change live data.
8. Check the key and connection. Run: ${doctor}
   ${doctorPass} If a line is marked ✗, fix the cause and run it again. Ignore a hint to install a model library this project does not use.
9. Check that the agent's own run arrived. Run: ${runs}
   Setup is done only when the run from step 7 is there as one run (check its start time, older runs are listed too) and its spanCount covers its model calls and tool calls. If it is missing or split into several small runs, go back to step 6.
10. Tell me which files you changed, the run's name and this link to see it: ${traceUrl}
   Tell me too that UNCOIL_API_KEY has to be set where this app is hosted, because .env.local stays on this computer. My editor does not load that file either: to let you read my runs with the Uncoil trace tools, I start the editor with UNCOIL_API_KEY set.
   If step 9 did not pass, or you could not run the agent, tell me plainly that setup is not finished and why.`;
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
