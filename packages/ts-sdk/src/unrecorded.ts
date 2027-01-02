import { builtin } from "./builtin";

const { AsyncLocalStorage } = builtin("node:async_hooks", () => require("node:async_hooks") as typeof import("node:async_hooks"));

const own = new AsyncLocalStorage<{ busy: boolean }>();

/**
 * Runs the SDK's own work, such as sending a step. Steps started in here are not recorded: an app that traces its own `fetch`
 * would otherwise make a step of every request that sends a step, without end. It ends with the work, because a queue that the
 * app shares with its `fetch` starts the app's next job from here. A queue that starts that job before our promise settles, as
 * p-limit does, still loses the steps of that one job.
 */
export function unrecorded<T>(fn: () => T): T {
  const work = { busy: true };
  const end = () => { work.busy = false; };
  return own.run(work, () => {
    let result: T | undefined;
    try { return result = fn(); } finally {
      const then = (result as { then?: unknown } | undefined)?.then;
      if (typeof then === "function") then.call(result, end, end);
      else end();
    }
  });
}

/** True inside `unrecorded`. */
export const isUnrecorded = () => own.getStore()?.busy === true;
