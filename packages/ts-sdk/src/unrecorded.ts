import { builtin } from "./builtin";

const { AsyncLocalStorage } = builtin("node:async_hooks", () => require("node:async_hooks") as typeof import("node:async_hooks"));

const own = new AsyncLocalStorage<true>();

/**
 * Runs the SDK's own work, such as sending a step. Steps started in here are not recorded: an app that traces its own `fetch`
 * would otherwise make a step of every request that sends a step, without end.
 */
export const unrecorded = <T>(fn: () => T): T => own.run(true, fn);

/** True inside `unrecorded`. */
export const isUnrecorded = () => own.getStore() === true;
