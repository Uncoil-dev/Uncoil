import { builtin } from "./builtin";

const { AsyncLocalStorage } = builtin("node:async_hooks", () => require("node:async_hooks") as typeof import("node:async_hooks"));

const own = new AsyncLocalStorage<{ busy: boolean }>();

/**
 * Runs the SDK's own work, such as the app's redact function. Steps started in here, or later by something it started, are not
 * recorded: a redact function that is traced itself would otherwise be called for its own step, without end.
 */
export const unrecorded = <T>(fn: () => T): T => own.run({ busy: true }, fn);

/**
 * The same for a request of ours, because an app can trace its own `fetch`. It ends with the request: a queue that the app shares
 * with its `fetch` starts the app's next job from here. A queue that starts that job before our promise settles, as p-limit does,
 * still loses the steps of that one job, and the job runs without its guard.
 */
export function unrecordedRequest<T>(send: () => Promise<T>): Promise<T> {
  const work = { busy: true };
  const end = () => { work.busy = false; };
  return own.run(work, () => {
    const answer = Promise.resolve(send());
    answer.then(end, end);
    return answer;
  });
}

/** True inside `unrecorded` and during a request of ours. */
export const isUnrecorded = () => own.getStore()?.busy === true;
