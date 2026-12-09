import { guardTarget, type SetCapOptions } from "./guard-cap";

export type HaltScope = "run" | "agent" | "project";
export interface Halt { scope: HaltScope; target?: string; reason?: string }

const USAGE = "Usage: uncoil kill --run <runId> | --agent <name> | --project [--reason \"why\"]\n       uncoil resume --run <runId> | --agent <name> | --project";

/** Reads exactly one of --run <id>, --agent <name> or --project, plus an optional --reason. Returns usage text when the flags don't add up. */
export function parseHaltTarget(args: string[]): Halt | string {
  const picked: Halt[] = [];
  let reason: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const next = args[i + 1];
    const hasValue = next !== undefined && !next.startsWith("--");
    if (arg === "--project") picked.push({ scope: "project" });
    else if (arg === "--run" || arg === "--agent") {
      if (!hasValue) return USAGE;
      picked.push({ scope: arg === "--run" ? "run" : "agent", target: next });
      i++;
    } else if (arg === "--reason") {
      if (!hasValue) return USAGE;
      reason = next;
      i++;
    } else if (arg === "--key" || arg === "--region" || arg === "--host") i++;
  }
  if (picked.length !== 1) return USAGE;
  return reason === undefined ? picked[0] : { ...picked[0], reason };
}

const label = (halt: Halt) => halt.scope === "project" ? "the whole project" : `${halt.scope} ${halt.target}`;
const flag = (halt: Halt) => halt.scope === "project" ? "--project" : `--${halt.scope} ${halt.target}`;

/**
 * Turns the remote kill switch on (kill) or clears it (resume) for one run, one agent or the whole project.
 * Guarded runs with `remoteKillSwitch` on pick it up at their next check. Never throws.
 */
export async function runHalt(action: "kill" | "resume", halt: Halt, options: SetCapOptions = {}): Promise<{ ok: boolean; message: string }> {
  const endpoint = guardTarget(options);
  if (typeof endpoint === "string") return { ok: false, message: endpoint };
  const { apiKey, host } = endpoint;
  const body = action === "kill" ? halt : { scope: halt.scope, target: halt.target };
  try {
    const response = await (options.fetch ?? fetch)(`${host}/api/guard/halts`, {
      method: action === "kill" ? "POST" : "DELETE",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const reply = (await response.json().catch(() => ({}))) as { error?: string; cleared?: number };
    if (!response.ok) return { ok: false, message: reply.error ?? `Nothing changed (HTTP ${response.status}).` };
    if (action === "kill") {
      return { ok: true, message: `Kill switch on for ${label(halt)}. Guarded runs with the remote kill switch on stop at their next check, within a few seconds. Undo with "uncoil resume ${flag(halt)}".` };
    }
    return { ok: true, message: reply.cleared === 0 ? `The kill switch was not on for ${label(halt)}. Nothing changed.` : `Kill switch cleared for ${label(halt)}. Runs it already stopped stay stopped; new guarded runs can start.` };
  } catch { return { ok: false, message: `Could not reach ${host}. Check your connection, region and UNCOIL_HOST.` }; }
}
