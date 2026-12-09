/** Prepaid AI check packs sold on the Billing page. Prices in US cents; checks never bill after use. */
export const AI_CHECK_PACKS = [
  { id: "10k", checks: 10_000, priceCents: 1_000 },
  { id: "30k", checks: 30_000, priceCents: 2_500 },
  { id: "70k", checks: 70_000, priceCents: 5_000 },
] as const;

export type AiCheckPackId = (typeof AI_CHECK_PACKS)[number]["id"];

export function aiCheckPack(id: string | undefined) {
  return AI_CHECK_PACKS.find((pack) => pack.id === id);
}
