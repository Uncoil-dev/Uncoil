import { UNCOIL_REGIONS } from "@/lib/regions";

/**
 * Copy text for running AI checks through the person's own coding agent, so the grading uses the
 * Claude, ChatGPT, Grok or OpenCode plan they already pay for instead of a model key on Uncoil.
 */

export type GradingProject = { id: string; name: string; origin: string };

/** A name is typed by people, so it stays quoted on one line. */
const quoted = (name: string) => JSON.stringify(name.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, 100));

/** Each project gets a tool connection of its own (ids share their first characters), so connecting one never changes another. */
export const gradingServerName = (projectId: string) => `uncoil-${projectId.slice(0, 12)}`;

/** The prompt that gives a coding agent the grading tools of one existing project. It never turns on tracing. */
export function connectPrompt({ id, name, origin }: GradingProject) {
  const server = gradingServerName(id);
  // A folder per project and the default file name: Node itself reads an --env-file flag and stops when the file is not there yet.
  const folder = `"$HOME/.uncoil/${id}"`;
  const file = `"$HOME/.uncoil/${id}/.env.local"`;
  const url = `${origin}/api/mcp`;
  const region = Object.values(UNCOIL_REGIONS).find((item) => item.origin === origin);
  // Always named, because a UNCOIL_REGION set in the shell would otherwise decide.
  const target = !region ? ` --host ${origin}` : ` --region ${region.id}`;
  const key = `KEY=$(sed -n 's/^UNCOIL_API_KEY=//p' ${file} | tr -d '"\\r')`;
  return `Connect yourself to my Uncoil project ${quoted(name)} (project id ${id}), so you can grade its AI checks. This only adds the grading tools: do not turn on tracing, do not create a project and do not change files in this folder. Follow the steps in order and stop to tell me if one fails. Never print the API key or ask me to paste it.

1. If ${file} exists, go to step 3.
2. Sign me in. Run this in the background, because it waits for me: mkdir -p ${folder} && (cd ${folder} && npx -y @uncoil.dev/sdk login${target})
   Without Node, run uvx --from "uncoil-sdk[login]" uncoil login${target} in that folder instead.
   Show me the web address and the code it prints. Tell me to choose the project ${quoted(name)} in the browser, not a new one. Ignore the "Next" hint it ends with.
3. Check that you are on the right project. Run: grep -x "UNCOIL_PROJECT_ID=${id}" ${file}
   If it prints nothing, I chose another project. Delete that file and stop. Tell me to revoke the key this sign-in just made, on the API keys page of the project I chose by mistake.
   Then check the key. Run: ${key}; curl -s -o /dev/null -w "%{http_code}" ${url} -H "Authorization: Bearer $KEY" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
   If it prints 401, the key was revoked: delete that file and go back to step 2. If it prints anything else but 200, stop and tell me.
4. Add the Uncoil tools for all folders, under the name ${server}. Read the key from the file inside the same command, as shown. If ${server} is already there, remove it first. In PowerShell, do the same with its own commands, and never show the key.
   - Claude Code: ${key}; claude mcp add --scope user --transport http ${server} ${url} --header "Authorization: Bearer $KEY" >/dev/null
   - Codex: codex mcp remove ${server}; ${key}; mkdir -p ~/.codex; printf '\\n[mcp_servers.${server}]\\nurl = "${url}"\\nhttp_headers = { Authorization = "Bearer %s" }\\n' "$KEY" >> ~/.codex/config.toml; chmod 600 ~/.codex/config.toml
   - OpenCode: in ~/.config/opencode/opencode.json add under "mcp" the entry "${server}": { "type": "remote", "url": "${url}", "headers": { "Authorization": "Bearer <key>" } }. Use a script that reads the key from the file and keeps my other settings.
   - Another agent: add a remote (streamable HTTP) MCP server to your user settings with that name, address and header.
5. Tell me it is connected, and that I should close you, start you again and go to step 2 on the Uncoil page. New tools only load in a new session.`;
}

/** The prompt that asks a connected agent to grade recent runs with the project's AI checks. */
export function gradePrompt({ id, name }: Pick<GradingProject, "id" | "name">, runs = 20) {
  const count = Math.min(20, Math.max(1, Math.floor(runs) || 20));
  const server = gradingServerName(id);
  return [
    `Grade the AI checks of my Uncoil project ${quoted(name)} on its ${count} newest runs.`,
    `Use only the tools of the MCP server ${server}: call list_ai_checks for the rubrics, list_runs with limit ${count} and days 30 for the runs, and read_run_to_grade to read each one. Use get_run and get_span when that tool cannot read a run, or for a rubric about single steps. If a call is refused because there were too many, wait a minute and go on.`,
    "Score each run from 0 to 1 by each rubric and save every grade with save_ai_check_grade, with one or two plain sentences on why.",
    `Give list_ai_checks and save_ai_check_grade the projectId ${id}. If they refuse it, stop and tell me. Never use another project id.`,
    `If the ${server} tools are missing, stop and tell me to do step 1 on the Uncoil page and then start you again.`,
  ].join(" ");
}

/** A link that opens Claude Code with the prompt typed in; the person still presses Enter. */
export function claudeCodeLink(prompt: string) {
  return `claude-cli://open?q=${encodeURIComponent(prompt)}`;
}

/** Why there is no "Sign in with Claude / ChatGPT / Grok" button, in plain words. */
export const NO_PLAN_SIGN_IN =
  "Why no Sign in with Claude, ChatGPT or Grok button? Anthropic does not allow other services to use Claude plan logins, and ChatGPT and SuperGrok plan sign-in is open only to partners they pick. Your own agent doing the grading on your computer is the way they allow.";
