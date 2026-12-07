import { PricingTakes } from "./takes";

/** Hidden, not indexed: five takes on the homepage price section. `?v=1..5` shows one, no value shows all. */
export default async function PricingPreviewPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  return <PricingTakes v={Number(v) || 0} />;
}
