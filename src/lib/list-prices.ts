import { cacheWritePrices, type ModelPrice } from "../../convex/modelPricing.ts";
import { models, PRICES_CHECKED } from "./tools/models.ts";

/**
 * Public list prices that ingest uses when a project has not saved its own price for a model.
 * Built from the same table as the free tools, so both agree. Open models priced at a third-party host (note "Priced at ...")
 * are left out, so a self-hosted Llama is never billed at someone else's rate. Cache reads use the listed cached price
 * and cache writes the provider's published multiple of the input price.
 */
export const LIST_PRICES: ModelPrice[] = models
  .filter((model) => !model.note?.startsWith("Priced at"))
  .map((model) => ({
    pattern: model.id,
    inputPerM: model.input,
    outputPerM: model.output,
    ...(model.cached === undefined ? {} : { cacheReadPerM: model.cached }),
    ...cacheWritePrices(model.id, model.input),
  }));

export const LIST_PRICES_CHECKED = PRICES_CHECKED;
