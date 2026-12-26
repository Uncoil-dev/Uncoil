import { cacheWritePrices, fastModeRates, longPromptRates, type ModelPrice } from "../../convex/modelPricing.ts";
import { modelsAt, PRICES_CHECKED } from "./tools/models.ts";

/** Short names a provider documents as pointing to one listed model. */
const ALIASES = [{ alias: "gpt-5.6", id: "gpt-5.6-sol" }];

/**
 * Public list prices at the time a step ran, which ingest uses when a project has not saved its own price for a model.
 * Built from the same table as the free tools, so both agree. Open models priced at a third-party host (note "Priced at ...")
 * are left out, so a self-hosted Llama is never billed at someone else's rate. Cache reads use the listed cached price
 * and cache writes the provider's published multiple of the input price. Long prompts and fast mode get the higher rate the provider publishes.
 */
export function listPricesAt(at: string | number): ModelPrice[] {
  const models = modelsAt(typeof at === "number" ? at : Date.parse(at));
  return [
    ...models,
    ...ALIASES.flatMap(({ alias, id }) => models.filter((model) => model.id === id).map((model) => ({ ...model, id: alias }))),
  ]
    .filter((model) => !model.note?.startsWith("Priced at"))
    .map((model) => ({
      pattern: model.id,
      inputPerM: model.input,
      outputPerM: model.output,
      ...(model.cached === undefined ? {} : { cacheReadPerM: model.cached }),
      ...cacheWritePrices(model.id, model.input),
      ...longPromptRates(model.id),
      ...fastModeRates(model.id),
    }));
}

export const LIST_PRICES_CHECKED = PRICES_CHECKED;
