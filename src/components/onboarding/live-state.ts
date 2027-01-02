/** Decides everything the live window beside the setup steps says. Facts in, words out: no queries and no drawing here. */
import { isSetupCheckRun, KEPT_RUN_PREFIX } from "@/lib/onboarding-runs";
import type { CloudHealth } from "@/components/onboarding/connection-check";

export type LiveRun = { runId: string; status: "running" | "completed" | "failed" | "cancelled"; startedAt: string; finishedAt?: string };
export type SetupTab = "agent" | "hand";
export type Probe = { state: "idle" | "sending" | "accepted" } | { state: "failed"; message: string };

export type LiveFacts = {
  now: number;
  /** When this page opened. */
  openedAt: number;
  projectCreatedAt?: number;
  /** Newest first, setup checks included. */
  runs: readonly LiveRun[];
  /** The agent run on show, or null while none has arrived. */
  run: LiveRun | null;
  /** True when the project had runs before this page opened: someone connecting a second agent. */
  connectedBefore?: boolean;
  keyUsedAt?: number | null;
  keyPaused?: boolean;
  /** Whether this browser tab still holds the one-time key, so it can send a test run. */
  hasKey: boolean;
  online: boolean;
  health: CloudHealth;
  tab: SetupTab;
  /** When the prompt or code was last copied, or null. */
  copiedAt: number | null;
  probe: Probe;
};

export type LiveRow = { state: "done" | "now" | "todo" | "bad"; text: string; right: string; timer: boolean };

export type LiveBody =
  | { kind: "steps" }
  | { kind: "waiting"; example: boolean }
  | { kind: "note"; title: string; text: string; link: "status" | "keys" | null }
  | { kind: "help"; title: string; points: string[]; text: string; button: "send" | "sending" | null };

export type LiveState = {
  header: { text: "Not connected yet" | "Listening" | "Offline" | "Problem on our side" | "Connected"; listening: boolean };
  rows: LiveRow[];
  body: LiveBody;
  /** A run is on show, so the window lights up. */
  lit: boolean;
  /** One sentence for screen readers. It changes only when the state does, never with the timers. */
  say: string;
};

/** Silence before the window offers help, counted from the last copy. A coding agent needs longer than a person who pastes code. */
export const QUIET_AFTER_MS: Record<SetupTab, number> = { agent: 300_000, hand: 120_000 };
/** Silence after a key was used without a run following it. */
export const QUIET_CONNECTED_MS = 120_000;

/** 0:08, 12:40 or 1:02:03. A clock that runs behind the server's never shows a negative time. */
export function timerText(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  return hours ? `${hours}:${two(Math.floor(total / 60) % 60)}:${two(total % 60)}` : `${Math.floor(total / 60)}:${two(total % 60)}`;
}

/** The clock time, or the date for another day. Empty when the time is not known. */
export function clockText(at: number | undefined | null, now: number) {
  if (at == null || !Number.isFinite(at)) return "";
  const date = new Date(at);
  return date.toDateString() === new Date(now).toDateString()
    ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const time = (value: string | undefined) => (value ? Date.parse(value) : NaN);

/**
 * When the agent's key first worked, as far as this page can tell, or null. A run or an SDK setup check proves it, a run kept from
 * the log checker does not: it is saved without a key.
 * The page's own test run uses the key too, so after one of those a used key alone proves nothing.
 */
export function connectedAt({ runs, run, keyUsedAt, probe }: Pick<LiveFacts, "runs" | "run" | "keyUsedAt" | "probe">): number | null {
  const sent = run ?? runs.find((item) => !item.runId.startsWith("onboarding-") && !item.runId.startsWith(KEPT_RUN_PREFIX));
  if (sent) return time(sent.startedAt);
  const ownTest = probe.state !== "idle" || runs.some((item) => item.runId.startsWith("onboarding-"));
  return keyUsedAt && !ownTest ? keyUsedAt : null;
}

/** The first page: nothing exists yet. */
export const NAME_STATE: LiveState = {
  header: { text: "Not connected yet", listening: false },
  rows: [
    { state: "now", text: "Name your project", right: "", timer: false },
    { state: "todo", text: "Connect your agent", right: "", timer: false },
    { state: "todo", text: "See your first run", right: "", timer: false },
  ],
  body: { kind: "waiting", example: false },
  lit: false,
  say: "",
};

export function liveState(facts: LiveFacts): LiveState {
  const { now, openedAt, run, health, online } = facts;
  const connected = connectedAt(facts);
  const isConnected = connected !== null;
  // Someone who comes back a day later has not been waiting on this page for a day.
  const connectedSince = Math.max(openedAt, connected || 0);
  const quiet = isConnected ? now - connectedSince >= QUIET_CONNECTED_MS : now - (facts.copiedAt ?? openedAt) >= QUIET_AFTER_MS[facts.tab];

  const header: LiveState["header"] = run
    ? { text: "Connected", listening: false }
    : !online || health === "unreachable"
      ? { text: "Offline", listening: false }
      : health === "down"
        ? { text: "Problem on our side", listening: false }
        : { text: "Listening", listening: true };

  const rows: LiveRow[] = [
    { state: "done", text: "Project created", right: clockText(facts.projectCreatedAt, now), timer: false },
    isConnected
      ? { state: "done", text: "Connected", right: clockText(connected, now), timer: false }
      : { state: "now", text: quiet ? "Nothing from your agent yet" : "Waiting for your agent", right: timerText(now - openedAt), timer: true },
    run
      ? runRow(run, now, Boolean(facts.connectedBefore))
      : isConnected
        ? { state: "now", text: "Waiting for the first run", right: timerText(now - connectedSince), timer: true }
        : { state: "todo", text: "First run", right: "", timer: false },
  ];

  const body = liveBody(facts, isConnected, quiet);
  const say = run
    ? run.status === "running" ? "Your agent is running." : `${rows[2].text}.`
    : body.kind === "note" || body.kind === "help"
      ? body.title
      : isConnected ? "Connected. Waiting for the first run." : "";
  return { header, rows, body, lit: run !== null && run.status !== "running", say };
}

function runRow(run: LiveRun, now: number, latest: boolean): LiveRow {
  if (run.status === "running") return { state: "now", text: "Your agent is running", right: timerText(now - time(run.startedAt)), timer: true };
  const right = clockText(time(run.finishedAt ?? run.startedAt), now);
  if (run.status === "failed") return { state: "bad", text: latest ? "Latest run failed" : "First run is in, and it failed", right, timer: false };
  const text = latest ? "Latest run" : run.status === "cancelled" ? "First run is in. It was stopped early" : "First run is in";
  return { state: "done", text, right, timer: false };
}

function liveBody({ run, online, health, keyPaused, tab, hasKey, probe }: LiveFacts, isConnected: boolean, quiet: boolean): LiveBody {
  if (run) return { kind: "steps" };
  if (!online) return { kind: "note", title: "You are offline.", text: "This page goes on by itself when you are back.", link: null };
  if (health === "unreachable") return { kind: "note", title: "This browser can't reach Uncoil.", text: "Check your connection, a VPN or a firewall.", link: null };
  if (health === "down") return { kind: "note", title: "Uncoil is having a problem right now, on our side.", text: "Runs may not arrive until we fix it, even if your setup is right. When this message goes away, run your agent again.", link: "status" };
  if (keyPaused) return { kind: "note", title: "This project's keys are paused.", text: "They kept sending far more than the Free plan allows. Turn them back on, then run your agent again.", link: "keys" };
  if (!quiet) return { kind: "waiting", example: true };
  if (isConnected) return { kind: "help", title: "Your key works, but no run has come in.", points: [
    "If your agent did run, look for a line that starts with Uncoil Warning in its output.",
    "Using OpenTelemetry? Your app's web requests alone make no run. Turn on tracing for your agent or model library too.",
  ], text: "Then run your agent once, on a task that uses a tool.", button: null };
  if (probe.state === "accepted") return { kind: "help", title: "Your key works.", points: [], text: "That was only our test. Now start your agent from the folder that holds .env.local.", button: null };
  if (probe.state === "failed") return { kind: "help", title: "The test run did not get in.", points: [], text: probe.message, button: hasKey ? "send" : null };
  return {
    kind: "help",
    title: "Nothing has reached us yet. Check these two.",
    points: [
      tab === "agent" ? "Did your coding agent finish, or is it waiting for an answer from you?" : "Did you run your agent after adding the code?",
      "Your agent must start from the folder that holds .env.local.",
    ],
    text: hasKey
      ? "Uncoil is up. Send a test run to see if your key works."
      : "Uncoil is up. Run uncoil doctor in that folder, or npx \"@uncoil.dev/sdk\" doctor for TypeScript. It names what is wrong.",
    button: hasKey ? (probe.state === "sending" ? "sending" : "send") : null,
  };
}

/** The agent run to show: the newest one that ended, so a fixed agent replaces its failed run, else the newest still going. */
export function shownRun<T extends LiveRun>(runs: readonly T[]): T | null {
  const own = runs.filter((run) => !isSetupCheckRun(run.runId));
  return own.find((run) => run.status !== "running") ?? own[0] ?? null;
}

/**
 * Whether a page that sees a first run may count it and send its email. The page inside the dashboard also opens for
 * projects with older runs, and for teammates who can't save that setup is done: both would count a run a second time.
 */
export function countsFirstRun({ ownPage, hadRuns, canAdmin }: { ownPage: boolean; hadRuns: boolean | undefined; canAdmin: boolean }) {
  return ownPage || (hadRuns === false && canAdmin);
}
