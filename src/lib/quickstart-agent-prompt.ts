import { CLAUDE_AGENT_PROMPT } from "@/lib/claude-agent-setup";
import { getUncoilRegion, ownOrigin, type UncoilRegionId } from "@/lib/regions";
import { CUSTOMER_IDS_CALL } from "@/lib/setup-snippets";

export type QuickstartLang = "python" | "typescript";

const PYTHON_LABEL = "Python:";
const TYPESCRIPT_LABEL = "TypeScript or JavaScript:";

/** The terminal sign-in, with the address of a self-hosted copy or the region when it is not the default one. */
export function loginCommand(lang: QuickstartLang, region: UncoilRegionId): string {
  const host = ownOrigin();
  return `${lang === "python" ? "uncoil login" : 'npx "@uncoil.dev/sdk" login'}${host ? ` --host ${host}` : region === "us" ? " --region us" : ""}`;
}

/** One whole model call in a span, so a coding agent does not have to guess where `step` comes from. */
const LLM_SPAN = {
  python: 'with uncoil.span("chat", type="llm", input=messages) as step: reply = call_model(messages); step.set_output(reply.text); step.set(model=..., input_tokens=..., output_tokens=...)',
  typescript: 'await span("chat", async (step) => { const reply = await callModel(messages); step.set({ model, inputTokens, outputTokens }); return reply; }, { type: "llm", input: messages })',
} as const;

/**
 * The prompt the in-app quickstart copies for a coding agent. Mirrors the steps on the agent setup docs page.
 * It never holds an API key, because a pasted prompt stays in the coding agent's history. It signs in instead, which
 * makes the project a new key, and `projectName` says which project to choose in the browser.
 * `lang: "both"` covers both languages in one text and lets the coding agent pick the one that fits the code.
 */
export function buildAgentPrompt({ lang, ...options }: { lang: QuickstartLang | "both"; region: UncoilRegionId; projectId: string; projectName?: string }): string {
  if (lang === "both") return mergeLanguages(buildAgentPrompt({ lang: "python", ...options }), buildAgentPrompt({ lang: "typescript", ...options }));
  const { region, projectId, projectName } = options;
  const python = lang === "python";
  // A self-hosted copy is not in the key, so the SDKs have to be told its address.
  const host = ownOrigin();
  const login = loginCommand(lang, region);
  const install = python
    ? `pip install "uncoil-sdk[login]" (version 0.9.0 or later, in the project's virtual environment, with its own tool, such as uv, if it has one). Add uncoil-sdk to requirements.txt or pyproject.toml. If PowerShell says that running scripts is disabled, do not change that setting: start the programs in .venv\\Scripts by their path, without activating it. If uncoil is not found, python -m uncoil is the same command.`
    : "npm install \"@uncoil.dev/sdk\" (version 0.9.0 or later, with the project's own package manager). If PowerShell says that running scripts is disabled, do not change that setting: use npm.cmd and npx.cmd.";
  const tracing = python
    ? "Call uncoil.init() once at startup, before the first model call. Skip init() for Gemini and any library step 7 does not name:\n     import uncoil\n     uncoil.init()"
    : 'Call init() once at startup, before the first model call. Skip init() for Gemini, the Vercel AI SDK, the Claude Agent SDK, plain fetch and any library step 7 does not name. In a CommonJS file write init(); without await:\n     import { init } from "@uncoil.dev/sdk";\n     await init().ready;\n   In a Next.js app put this in instrumentation.ts instead, in the folder that holds the app folder:\n     export async function register() { if (process.env.NEXT_RUNTIME === "nodejs") { const { init } = await import("@uncoil.dev/sdk"); await init().ready; } }\n   and add this to next.config, or init() does not see the calls. Keep names that are already in the list:\n     serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"],';
  const loadKey = " The SDK reads it by itself when the app starts from this folder.";
  const doctor = python ? "uncoil doctor" : "npx \"@uncoil.dev/sdk\" doctor";
  const doctorPass = 'If you need the doctor check, it must name the project under "Traces will land in". Its test trace is not my agent, so a pass does not finish the setup.';
  const runs = `${python ? "uncoil" : 'npx "@uncoil.dev/sdk"'} runs --since 30m --json`;
  // init() alone records each model call as its own run, which splits one agent run and leaves its tools out.
  const routes = python
    ? [
        '- My own loop with openai or Anthropic: put @uncoil.trace_agent(name="my-agent") on the function that runs the agent, and run each tool inside: with uncoil.span("tool_name", type="tool", input=args) as step: and call step.set_output(result) in it. Model calls inside join that run.',
        "- Gemini (google-genai): wrap the client once, client = uncoil.wrap_google_genai(genai.Client()), then do as for my own loop. Only client.models calls are recorded. For client.chats or the older google-generativeai, keep the client as it is and put each send_message or generate_content call in an llm span, as below. If the library runs the tools itself, the reply has only the last model call's tokens: tell me the cost shows too low.",
        '- LangGraph, or create_agent from LangChain: uncoil.init() already groups the run. To name it, pass config={"callbacks": [uncoil.langgraph_callback(name="my-agent")]} when you invoke it.',
        '- LangChain in my own loop: put @uncoil.trace_agent(name="my-agent") on the function that runs the agent. Put no span on tools made with @tool: init() records them.',
        "- OpenAI Agents SDK: also call add_trace_processor(uncoil.openai_agents_processor()) once at startup.",
      ]
    : [
        '- My own loop with openai or Anthropic: wrap the function that runs the agent with traceAgent(fn, { name: "my-agent" }), which returns a new function, and run each tool with await span("tool_name", () => tool(args), { type: "tool", input: args }). Both come from @uncoil.dev/sdk. Model calls inside join that run. If it streams, wrap the async function* that yields the answer.',
        "- Gemini (@google/genai): wrap the client once with wrapGoogleGenAI(client) from @uncoil.dev/sdk, then do as for my own loop. ai.chats is not recorded: use llm spans, as below.",
        "- Vercel AI SDK: wrap the model with wrapLanguageModel({ model, middleware: uncoilMiddleware() }), the tools with traceTools(tools), the agent function with traceAgent. If that function returns the result of streamText, the run ends before the answer does and hides a failure: wrap an async function* that yields the chunks instead, and adjust its callers. A returned web Response is fine as it is.",
        "- LangChain or LangGraph: pass callbacks: [new UncoilLangGraphHandler({ name: \"my-agent\" })] when you invoke it. In my own loop, pass it to each model and tool call and also use traceAgent.",
        "- OpenAI Agents SDK: also call addTraceProcessor(new UncoilTracingProcessor()) once at startup.",
      ];
  // The sign-in page lets the person pick any project. A name is typed by people, so it stays quoted on one line.
  const name = projectName?.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, 100);
  const pick = name ? `\n   In the browser I have to choose the project ${JSON.stringify(name)}. Tell me that with the address. If the command then reports another project, stop and tell me.` : "";
  const signIn = `Sign me in. Run: ${login}
   It prints a web address and a short code. Show both to me so I can approve it in the browser. It waits for me, so run it in the background${python ? ", with PYTHONUNBUFFERED=1 set, or the address does not show up in a log" : ""}. Do not stop there: check every few seconds until the command ends. Go on without a message from me only if it says it connected to a project. If I cancelled, stop and ask me. If the code ran out, run it again. It writes UNCOIL_API_KEY and UNCOIL_PROJECT_ID into .env.local. Never ask me to paste a key in this chat, and never invent or hard-code one. If I cannot sign in this way, ask me to put UNCOIL_API_KEY in .env.local myself, with the key from the By hand tab of the setup page or a new one from the API keys page.${host ? ` Then add UNCOIL_HOST there too.` : ""}${pick}`;
  const traceUrl = `${getUncoilRegion(region).origin}/dashboard/${projectId}/tracing`;

  const { name: regionName, hostname } = getUncoilRegion(region);

  const address = host ?? `https://${hostname}`;
  // Node's fetch ignores proxy variables unless told otherwise, so curl can pass where the SDK fails. The Python SDK follows them, like curl.
  const reach = python
    ? `curl -sSI ${address} (curl.exe in PowerShell)`
    : `node -e "fetch('${address}').then(r=>console.log('reached',r.status),e=>console.log('failed',e.cause?.code||e.message))"\n   If it fails and HTTPS_PROXY is set or the error is about a certificate, try once more with NODE_USE_ENV_PROXY=1 and NODE_USE_SYSTEM_CA=1 (Node 22.21 or later; with an older one, run npx -y -p node@24 -c "node -p process.execPath" and put the folder it prints first in PATH). If that works, do the same for every command below that talks to Uncoil, and tell me the app needs it on this network.`;

  const where = host
    ? `This project is on a self-hosted Uncoil, so the SDK needs UNCOIL_HOST=${host}.`
    : `This project is in the ${regionName} region (UNCOIL_REGION=${region}, host ${hostname}). The key carries the region, so set no region or host yourself.`;

  return `Set up Uncoil tracing in this project. Uncoil records the model and tool calls of an AI agent. Follow these steps in order and stop to tell me if one fails.
${where}

1. Look at the project first: which model SDK or agent framework does it use? Tell me in one line.
2. Before you change any file, check that this machine can reach Uncoil.
   Run: ${reach}
   Any answer from the site itself is fine, also a redirect. No answer, or a proxy that refuses (such as "CONNECT tunnel failed, response 403"), means this app or network blocks it. Do not work around a block. Let me lift it, before you edit anything:
   - If you can ask me to approve network access for a command, or to run it outside the sandbox, ask that now. Do the same for every command below that talks to Uncoil, and go on.
   - If you cannot, write only this and wait for my answer: this app blocks Uncoil. Allow ${new URL(address).host} in its network settings (in the Claude app: Settings > Capabilities > Allowed websites > Manage > Add a website), then say "done" and I do the rest. When I answer, check again and go on.
   - Only if it is still blocked, or I say I cannot allow it: do steps 3 and 5 to 7, check the code with the project's own type check or tests, skip steps 4, 8 and 9, and end as step 10 says for a blocked app.
3. Install: ${install}
4. ${signIn}
5. Add .env.local to .gitignore (create one if missing). Never print or commit the key.${loadKey}
6. ${tracing}
   Never put the key in browser or client code.
7. Make one agent run show up as one run with its tool calls. Name it after this agent. Use the line that fits:
   ${routes.join("\n   ")}
   - ${CLAUDE_AGENT_PROMPT[lang]}
   - Another model library (such as LiteLLM) or plain ${python ? "requests" : "fetch"}: as for my own loop, plus each model call in an llm span with the reply's model and tokens: ${LLM_SPAN[lang]}
   - If the app serves many customers or chats and you traced the agent function yourself: remove that ${python ? "decorator" : "wrap"} and wrap the function at each call instead, with ids the app already has (never an email or a name): ${CUSTOMER_IDS_CALL[lang]}${python ? " (client = uncoil.UncoilClient(), made once at startup)" : ""}
   - Another agent framework: follow https://www.uncoil.dev/docs/provider-integrations
   Then read the function you traced. Uncoil marks a run as failed only when an error leaves that function. If it catches its own errors and returns something like { status: "failed" }, a failed run shows as completed. Move the body of its try into a function of its own, trace that one instead, and call it inside the try. The catch stays outside, so callers get the same answer as before. If the body also returns a failure without an error, throw there and let the catch return it. Errors the agent recovers from stay as they are.
   Set token counts only from the reply. If it has none, leave them out and never make them up.
8. Run the agent once for real, on a task with a tool. If it is a web app, start it, send it one request, then stop the one you started. The model calls of one normal run are fine without asking. Ask me first if a tool, or starting the app, could send a message, change live data or spend money beyond that (a purchase, a paid service, a large batch).
9. Check that the run arrived. Run: ${runs}
   If the run is not listed after a minute, run ${doctor}, fix the lines marked ✗, then do step 8 and this check again.
   Setup is done only when the run from step 8 is there as one run (check its start time) and its spanCount covers its model and tool calls, plus one for the agent. It can take a few seconds. If it is split into several runs, go back to step 7. ${doctorPass} Ignore hints to install a model library this project does not use.
10. End with a short answer, at most six lines and no commands for me: that setup is done, the link to my run (${traceUrl}), which files you changed, and that UNCOIL_API_KEY has to be set where this app is hosted.
   If step 9 did not pass, say plainly that setup is not finished and why.
   If the app stayed blocked, say that setup is not finished and give me one line to paste in a terminal on my own computer, and nothing else to do. It goes to this folder, installs the dependencies, signs in (step 4) and runs this agent, joined with ; in PowerShell (where npm and npx are npm.cmd and npx.cmd) and && elsewhere. Say that my run then shows at the link above. If your changes are not on my computer yet, say how I get them there.`;
}

/** Joins the two versions step by step: lines they share appear once, the others under their language. */
function mergeLanguages(python: string, typescript: string): string {
  const [intro, ...pythonSteps] = python.split(/\n(?=\d+\. )/);
  const typescriptSteps = typescript.split(/\n(?=\d+\. )/).slice(1);
  const steps = pythonSteps.map((step, index) => {
    if (index === 0) {
      return "1. Look at the project first: find the code that calls the model. Is it Python, or TypeScript or JavaScript? With which model SDK or agent framework? Tell me in one line.\n   Where a step names both languages, follow only the lines for that code's language, even if the project has both.";
    }
    const a = step.split("\n");
    const b = typescriptSteps[index].split("\n");
    if (step === typescriptSteps[index]) return step;
    let start = 0;
    while (a[start] === b[start]) start += 1;
    let end = 0;
    while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
    const own = (lines: string[]) => lines.slice(start, lines.length - end);
    const shared = a.slice(a.length - end);
    if (start > 0) return [...a.slice(0, start), `   ${PYTHON_LABEL}`, ...own(a), `   ${TYPESCRIPT_LABEL}`, ...own(b), ...shared].join("\n");
    const number = `${index + 1}. `;
    const [pythonFirst, ...pythonRest] = own(a);
    const [typescriptFirst, ...typescriptRest] = own(b);
    return [`${number}${PYTHON_LABEL} ${pythonFirst.slice(number.length)}`, ...pythonRest, `   ${TYPESCRIPT_LABEL} ${typescriptFirst.slice(number.length)}`, ...typescriptRest, ...shared].join("\n");
  });
  return [intro, ...steps].join("\n");
}
