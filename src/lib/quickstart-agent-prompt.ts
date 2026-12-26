import { CLAUDE_AGENT_PROMPT } from "@/lib/claude-agent-setup";
import { getUncoilRegion, ownOrigin, type UncoilRegionId } from "@/lib/regions";
import { CUSTOMER_IDS_CALL } from "@/lib/setup-snippets";

export type QuickstartLang = "python" | "typescript";

const CUSTOMER_LINE_START = "If the app serves many customers or chats";

/**
 * The prompt the in-app quickstart copies for a coding agent. Mirrors the steps on the agent setup docs page.
 * With the project's one-time key it hands that key over. Without one it signs in, which makes the project a new key,
 * and `projectName` says which project to choose in the browser.
 */
export function buildAgentPrompt({ lang, region, projectId, apiKey, projectName }: { lang: QuickstartLang; region: UncoilRegionId; projectId: string; apiKey?: string; projectName?: string }): string {
  const python = lang === "python";
  // A self-hosted copy is not in the key, so the SDKs have to be told its address.
  const host = ownOrigin();
  const loginCommand = python ? "uncoil login" : "npx @uncoil.dev/sdk login";
  const login = `${loginCommand}${host ? ` --host ${host}` : region === "us" ? " --region us" : ""}`;
  const install = python
    ? `pip install ${apiKey ? "uncoil-sdk" : '"uncoil-sdk[login]"'} (in the project's own virtual environment, with its own tool, such as uv or poetry, if it has one). Add uncoil-sdk to requirements.txt or pyproject.toml.`
    : "npm install @uncoil.dev/sdk (with the project's own package manager)";
  const tracing = python
    ? "Call uncoil.init() once at startup, before the first model call. Skip that one line for Gemini. The last line sends the final steps when a script crashes:\n     import atexit\n     import uncoil\n     uncoil.init()\n     atexit.register(uncoil.flush)"
    : 'Call init() once at startup, before the first model call. Skip init() for Gemini, the Vercel AI SDK, the Claude Agent SDK and plain fetch: it does not see those. In a CommonJS file write init(); without await:\n     import { init } from "@uncoil.dev/sdk";\n     await init().ready;\n   In a Next.js app put this in instrumentation.ts instead, in the folder that holds the app folder:\n     export async function register() { if (process.env.NEXT_RUNTIME === "nodejs") { const { init } = await import("@uncoil.dev/sdk"); await init().ready; } }\n   and add this to next.config, or init() does not see the calls. Keep names that are already in the list:\n     serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"],\n   If the agent is a script, not a server, add .finally(() => flush()) to the call that runs it (flush is in @uncoil.dev/sdk), or a crash sends nothing.';
  const loadKey = " The SDK reads it by itself when the app starts from this folder.";
  const doctor = python ? "uncoil doctor" : "npx @uncoil.dev/sdk doctor";
  const doctorPass = 'It must name the project under "Traces will land in". Its test trace is not my agent, so a pass does not finish the setup.';
  const runs = `${python ? "uncoil" : "npx @uncoil.dev/sdk"} runs --since 30m --json`;
  // init() alone records each model call as its own run, which splits one agent run and leaves its tools out.
  const routes = python
    ? [
        '- My own loop with openai or Anthropic: put @uncoil.trace_agent(name="my-agent") on the function that runs the agent (it must return its answer, not yield it), and run each tool inside: with uncoil.span("tool_name", type="tool", input=args) as step: and call step.set_output(result) in it. Model calls inside join that run.',
        "- Gemini (google-genai): wrap the client once, client = uncoil.wrap_google_genai(genai.Client()), then do the same as for my own loop. Only client.models calls are recorded. For client.chats or the older google-generativeai, keep the client as it is and put each send_message or generate_content call in an llm span, as below. If the library runs the tools itself, the reply has only the last model call's tokens: tell me the cost shows too low.",
        "- LangGraph: uncoil.init() already groups the run. Change nothing.",
        '- LangChain in my own loop: put @uncoil.trace_agent(name="my-agent") on the function that runs the agent, remove uncoil.init() so no model call is recorded twice, and pass config={"callbacks": [uncoil.langgraph_callback()]} to each model and tool call. Put no span or observe on tools made with @tool: the callback records them.',
        "- OpenAI Agents SDK: remove uncoil.init() and call add_trace_processor(uncoil.openai_agents_processor()) once at startup, so no call is recorded twice.",
      ]
    : [
        '- My own loop with openai or Anthropic: wrap the function that runs the agent with traceAgent(fn, { name: "my-agent" }), which returns a new function (fn must return its answer, not yield it), and run each tool with await span("tool_name", () => tool(args), { type: "tool", input: args }). Both come from @uncoil.dev/sdk. Model calls inside join that run.',
        "- Gemini (@google/genai): wrap the client once with wrapGoogleGenAI(client) from @uncoil.dev/sdk, then do as for my own loop. ai.chats is not recorded: use llm spans, as below.",
        "- Vercel AI SDK: wrap the model with wrapLanguageModel({ model, middleware: uncoilMiddleware() as never }), the tools with traceTools(tools), the agent function with traceAgent.",
        "- LangChain or LangGraph: remove init() and pass callbacks: [new UncoilLangGraphHandler()] when you invoke it. In my own loop, also use traceAgent.",
        "- OpenAI Agents SDK: remove init() and call addTraceProcessor(new UncoilTracingProcessor()) once at startup.",
      ];
  // The sign-in page lets the person pick any project. A name is typed by people, so it stays quoted on one line.
  const name = projectName?.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, 100);
  const pick = name ? `\n   In the browser I have to choose the project ${JSON.stringify(name)}. Tell me that with the address. If the command then reports another project, stop and tell me.` : "";
  const signIn = apiKey
    ? `Save my key. Add ${host ? "these lines" : "this line"} to .env.local in the folder the app starts from, and keep what is already in that file:\n     UNCOIL_API_KEY=${apiKey}${host ? `\n     UNCOIL_HOST=${host}` : ""}\n   Use the key nowhere else and do not repeat it to me.`
    : `Sign me in. Run: ${login}
   It prints a web address and a short code. Show both to me and wait while I approve it in the browser. It waits for me, so run it in the background${python ? ", with PYTHONUNBUFFERED=1 set, or the address does not show up in a log" : ""}. If its code runs out first, run it again. It writes UNCOIL_API_KEY and UNCOIL_PROJECT_ID into .env.local. Never ask me to paste a key, and never invent or hard-code one.${host ? ` Then add UNCOIL_HOST there too.` : ""}${pick}`;
  const traceUrl = `${getUncoilRegion(region).origin}/dashboard/${projectId}/tracing`;

  const { name: regionName, hostname } = getUncoilRegion(region);

  const where = host
    ? `This project is on a self-hosted Uncoil, so the SDK needs UNCOIL_HOST=${host}.`
    : `This project is in the ${regionName} region (UNCOIL_REGION=${region}, host ${hostname}). The key carries the region, so set no region or host yourself.`;

  return `Set up Uncoil tracing in this project. Uncoil records the model and tool calls of an AI agent. Follow these steps in order and stop to tell me if one fails.
${where}

1. Look at the project first: which model SDK or agent framework does it use? Tell me in one line.
2. Install: ${install}
3. ${signIn}
4. Make sure .env.local is in .gitignore. Never print or commit it.${loadKey}
5. Add tracing. ${tracing}
   Never put the key in browser or client code.
6. Make one agent run show up as one run with its tool calls. Name it after this agent. Use the line that fits:
   ${routes.join("\n   ")}
   - ${CLAUDE_AGENT_PROMPT[lang]}
   - Another model library or plain ${python ? "requests" : "fetch"}: init() does not see those calls. Do the same as for my own loop, and run each model call in a span with type "llm" too. Set its model and tokens from the reply, or the cost is missing: ${python ? "step.set(model=..., input_tokens=..., output_tokens=...)" : "step.set({ model, inputTokens, outputTokens })"}
   - ${CUSTOMER_LINE_START} and you traced the agent function yourself: remove that ${python ? "decorator" : "wrap"} and wrap the function at each call instead, with ids the app already has (never an email or a name): ${CUSTOMER_IDS_CALL[lang]}${python ? " (client = uncoil.UncoilClient(), made once at startup)" : ""}
   - Another agent framework: follow https://www.uncoil.dev/docs/provider-integrations
7. Run the agent once for real, on a task that uses a tool. Ask me first if that could send a message, spend money or change live data.
8. Check the key and connection. Run: ${doctor}
   ${doctorPass} Fix lines marked ✗ and run it again, but ignore a hint to install a model library this project does not use.
9. Check that the agent's own run arrived. Run: ${runs}
   Setup is done only when the run from step 7 is there as one run (check its start time) and its spanCount covers its model calls and tool calls, plus one for the agent itself. If it is missing or split into several small runs, go back to step 6.
10. Tell me which files you changed, the run's name and this link to see it: ${traceUrl}
   Tell me too that UNCOIL_API_KEY has to be set where this app is hosted.
   If step 9 did not pass, or you could not run the agent, tell me plainly that setup is not finished and why.`;
}

export type AgentLink = { id: "claude-code" | "cursor"; label: string; href: string };

/**
 * Links that open a coding agent with the setup prompt already typed in; the person still presses
 * Enter. Claude Code takes at most 5,000 prompt characters and Cursor 10,000 URL characters, so a
 * button is left out when the prompt would not fit (Copy still works). Before that, the line about
 * customer ids goes, then the line that names the project: the sign-in page starts on that project
 * anyway. Keys never go into a URL.
 */
export function agentLinks(prompt: string): AgentLink[] {
  const full = prompt.replace(/uncoil_sk_\S+/g, "<key from .env.local>");
  const short = full.split("\n").filter((line) => !line.startsWith(`   - ${CUSTOMER_LINE_START}`)).join("\n");
  const texts = [full, short, short.replace(/\n {3}In the browser I have to choose the project .*/, "")];
  const links: AgentLink[] = [];
  const claude = texts.find((text) => text.length <= 5000);
  if (claude !== undefined) links.push({ id: "claude-code", label: "Open Claude Code", href: `claude-cli://open?q=${encodeURIComponent(claude)}` });
  const cursor = texts.map((text) => `https://cursor.com/link/prompt?text=${encodeURIComponent(text)}`).find((href) => href.length <= 10_000);
  if (cursor) links.push({ id: "cursor", label: "Open Cursor", href: cursor });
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
