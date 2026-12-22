/** Ties provider requests to the AI operation they belong to. `tracedProviderCall` reports every request on Uncoil's key here. */
import { AsyncLocalStorage } from "node:async_hooks";
import type { AiMeter, AiOutcome } from "./ai-cost.ts";

const current = new AsyncLocalStorage<AiMeter>();

export function withMeter<T>(meter: AiMeter, fn: () => Promise<T>) {
  return current.run(meter, fn);
}

/** Runs one provider request, counted by the meter of the operation it belongs to, if there is one. */
export function meterRequest<T extends AiOutcome>(model: string, run: () => Promise<T>): Promise<T> {
  const meter = current.getStore();
  return meter ? meter.track(model, run) : run();
}
