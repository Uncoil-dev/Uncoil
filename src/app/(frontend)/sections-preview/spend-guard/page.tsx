import { SpendTakes } from "./takes";

/** Hidden, not indexed: five takes on the Spend Guard section, under the real hero. `?v=1` to `?v=5` shows one. */
export default async function SpendGuardPreviewPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  const n = Number(v);
  return <SpendTakes only={Number.isInteger(n) && n >= 1 && n <= 5 ? n : undefined} />;
}
