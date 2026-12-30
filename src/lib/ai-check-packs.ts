/** Whether AI check packs and monthly levels can be bought. Off while AI judges and test grades can't run on Uncoil's model; the pricing texts follow it. A project that bought some is not held to the monthly budget for its checks. */
export const AI_CHECKS_ON_SALE = false as boolean;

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

/** Monthly price in US cents for each AI check level (extra checks per month on a paid plan). */
export const AI_CHECK_LEVEL_PRICES: Record<number, number> = { 5_000: 500, 20_000: 1_500, 60_000: 3_900 };

/** The level a monthly price pays for, read back from Stripe so a level change is only counted once it is paid. */
export function aiCheckLevelForCents(cents: number | null | undefined) {
  const match = Object.entries(AI_CHECK_LEVEL_PRICES).find(([, price]) => price === cents);
  return match ? Number(match[0]) : 0;
}
