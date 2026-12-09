import type { ModelPrice } from "../../convex/modelPricing.ts";
import { models, PRICES_CHECKED } from "./tools/models.ts";

/**
 * Public list prices that ingest uses when a project has not saved its own price for a model.
 * Built from the same table as the free tools, so both agree. Open models priced at a third-party host (note "Priced at ...")
 * are left out, so a self-hosted Llama is never billed at someone else's rate. Cache reads use the listed cached price;
 * cache writes cost 1.25 times the input price on Anthropic models (five-minute cache) and the normal input price elsewhere.
 */
export const LIST_PRICES: ModelPrice[] = models
  .filter((model) => !model.note?.startsWith("Priced at"))
  .map((model) => ({
    pattern: model.id,
    inputPerM: model.input,
    outputPerM: model.output,
    ...(model.cached === undefined ? {} : { cacheReadPerM: model.cached }),
    ...(model.provider === "Anthropic" ? { cacheWritePerM: model.input * 1.25 } : {}),
  }));

export const LIST_PRICES_CHECKED = PRICES_CHECKED;
