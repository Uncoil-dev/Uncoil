// Daily model price refresh. Reads the public LiteLLM price list
// (https://github.com/BerriAI/litellm, MIT licence, Copyright (c) 2023 Berri AI)
// and rewrites prices in src/lib/tools/models.ts for models we already list.
// Only prices (facts) are copied, and the licence notice is kept in that file's header.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const SOURCE_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
export const MAX_DROP = 0.85;
const FILE = "src/lib/tools/models.ts";
const round = (n) => Math.round(n * 1e6) / 1e6;

/** Pure: the upstream row for one of our names. Some providers are listed with a prefix, and Mistral's short names point to its newest model. */
export function upstreamRow(id, upstream) {
  const names = [`mistral/${id}-latest`, id, ...["gemini", "xai", "deepseek", "mistral"].map((prefix) => `${prefix}/${id}`)];
  return upstream[names.find((name) => upstream[name])];
}

/** Pure: compares our models with the upstream list. Returns { changes, rejected }. */
export function diffPrices(ours, upstream) {
  const changes = [];
  const rejected = [];
  for (const model of ours) {
    const up = upstreamRow(model.id, upstream);
    if (!up || typeof up !== "object") continue;
    const input = Number(up.input_cost_per_token) * 1e6;
    const output = Number(up.output_cost_per_token) * 1e6;
    if (!(output > 0) || !(input >= 0) || !Number.isFinite(input)) {
      rejected.push({ id: model.id, reason: "missing or zero price" });
      continue;
    }
    const next = { input: round(input), output: round(output) };
    if (model.cached !== undefined && up.cache_read_input_token_cost !== undefined) next.cached = round(Number(up.cache_read_input_token_cost) * 1e6);
    const was = { input: model.input, output: model.output, ...(model.cached !== undefined ? { cached: model.cached } : {}) };
    const keys = Object.keys(next).filter((k) => Number.isFinite(next[k]));
    if (!keys.some((k) => next[k] !== was[k])) continue;
    if (model.dated) {
      rejected.push({ id: model.id, reason: "has a dated price change, check its line by hand" });
      continue;
    }
    const drop = keys.find((k) => was[k] > 0 && next[k] < was[k] * (1 - MAX_DROP));
    if (drop) {
      rejected.push({ id: model.id, reason: `${drop} price dropped more than ${MAX_DROP * 100}%` });
      continue;
    }
    changes.push({ id: model.id, ...Object.fromEntries(keys.map((k) => [k, next[k]])), was });
  }
  return { changes, rejected };
}

/** Pure: rewrites the changed prices on each model's own line and stamps the check date. */
export function applyChanges(source, changes, date) {
  let out = source;
  for (const change of changes) {
    out = out.replace(new RegExp(`^(.*\\{ id: "${change.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}",.*)$`, "m"), (line) => {
      for (const k of ["input", "output", "cached"]) {
        if (change[k] !== undefined) line = line.replace(new RegExp(`\\b${k}: [0-9.]+`), `${k}: ${change[k]}`);
      }
      return line;
    });
  }
  if (date) {
    const label = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    out = out.replace(/PRICES_CHECKED = "[^"]*"/, `PRICES_CHECKED = "${date}"`).replace(/PRICES_CHECKED_LABEL = "[^"]*"/, `PRICES_CHECKED_LABEL = "${label}"`);
  }
  return out;
}

async function main() {
  const source = readFileSync(FILE, "utf8");
  const ours = [...source.matchAll(/\{ id: "([^"]+)".*?\binput: ([0-9.]+), output: ([0-9.]+)(?:, cached: ([0-9.]+))?.*/g)].map((m) => ({
    id: m[1], input: Number(m[2]), output: Number(m[3]), ...(m[4] !== undefined ? { cached: Number(m[4]) } : {}), dated: m[0].includes(", next: "),
  }));
  const res = await fetch(SOURCE_URL);
  if (!res.ok) throw new Error(`Price list request failed: ${res.status}`);
  const { changes, rejected } = diffPrices(ours, await res.json());
  const lines = [
    ...changes.map((c) => `- ${c.id}: input ${c.was.input} to ${c.input}, output ${c.was.output} to ${c.output}`),
    ...(rejected.length ? ["", "Skipped by the sanity checks:", ...rejected.map((r) => `- ${r.id}: ${r.reason}`)] : []),
  ];
  writeFileSync(process.env.PRICE_REFRESH_SUMMARY ?? "price-refresh-summary.md", lines.join("\n") + "\n");
  if (changes.length === 0) return console.log("No price changes.");
  writeFileSync(FILE, applyChanges(source, changes, new Date().toISOString().slice(0, 10)));
  console.log(`${changes.length} price change(s) written.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
