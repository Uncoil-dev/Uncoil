import { clock } from "./clock";
import type { Spool } from "./spool";

/** A span whose request has no answer yet. */
export type UnsentSpan = {
  url: string;
  apiKey: string;
  body: string;
  spanId: string;
  /** The disk copy the span is kept in until Uncoil gave a final answer for it. */
  spool: Spool | null;
  /** Uncoil asked for no requests before this time. */
  heldUntil: () => number;
};

/** Spans of clients that flush on exit, kept here from the moment they are recorded until they are answered. */
export const unsentSpans = new Set<UnsentSpan>();

/** How long a process that still has spans to send may be held at exit. The Python SDK waits as long. */
const EXIT_WAIT_MS = 2_000;

/** An answer other than a 5xx, 408 or 429 is final; the others are worth another try. */
export function isFinalStatus(status: number) {
  return status < 500 && status !== 408 && status !== 429;
}

/** Uncoil answers in JSON, so a 404 that is not comes from a proxy in front of it, for example during an update, and counts as a 503. */
export function statusOf(response: Response) {
  return response.status === 404 && !response.headers.get("content-type")?.includes("json") ? 503 : response.status;
}

// Runs in the worker thread. slots[0] becomes 1 when it is finished, slots[i + 1] is the HTTP status for jobs[i].
// It stops at a 429, because every refused request counts toward pausing the key, and after a few failures when Uncoil is down.
const WORKER_SOURCE = `
const { jobs, slots, waitMs } = require("node:worker_threads").workerData;
let next = 0;
let failures = 0;
async function lane() {
  while (next < jobs.length) {
    const i = next++;
    const { url, apiKey, body } = jobs[i];
    try {
      const response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(waitMs), headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" }, body });
      // As in statusOf() above. A bundler can rename that one, so it is written out here.
      const status = response.status === 404 && !(response.headers.get("content-type") || "").includes("json") ? 503 : response.status;
      Atomics.store(slots, i + 1, status);
      if (status === 429 || (status >= 500 && ++failures > 16)) next = jobs.length;
      await response.arrayBuffer();
    } catch { if (++failures > 16) next = jobs.length; }
  }
}
Promise.all(Array.from({ length: 8 }, lane)).finally(() => { Atomics.store(slots, 0, 1); Atomics.notify(slots, 0); });
`;

/**
 * Send what is left while the process exits. After process.exit() or an uncaught error the event loop no longer
 * runs, so requests in flight never finish. A worker thread has its own loop: it repeats those requests while
 * this thread waits. Uncoil ignores a span it already has, so repeating one that did arrive is safe.
 */
export function sendUnsentSpans(waitMs = EXIT_WAIT_MS) {
  // A pause Uncoil asked for that outlasts the wait would only end in refusals; with `spool` on those spans stay on disk for the next start.
  const spans = [...unsentSpans].filter((span) => span.heldUntil() <= clock() + waitMs);
  unsentSpans.clear();
  if (spans.length === 0) return;
  try {
    const { Worker } = process.getBuiltinModule("node:worker_threads");
    const slots = new Int32Array(new SharedArrayBuffer(4 * (spans.length + 1)));
    const jobs = spans.map(({ url, apiKey, body }) => ({ url, apiKey, body }));
    // A worker takes over the flags of the process and those in NODE_OPTIONS. Without them, code the app preloads
    // with --require does not run a second time here.
    new Worker(WORKER_SOURCE, { eval: true, execArgv: [], env: { ...process.env, NODE_OPTIONS: "" }, workerData: { jobs, slots, waitMs } });
    Atomics.wait(slots, 0, 0, waitMs);
    const spools = new Set<Spool>();
    spans.forEach(({ spanId, spool }, i) => {
      const status = Atomics.load(slots, i + 1);
      if (!spool || status === 0 || !isFinalStatus(status)) return;
      spool.done(spanId);
      spools.add(spool);
    });
    // Compacting rewrites the whole file, so it happens once per file and not once per span.
    for (const spool of spools) spool.compact();
  } catch {
    // No worker threads here (an older Node.js, a locked-down runtime): a disk copy, with `spool` on, is sent on the next start.
  }
}
