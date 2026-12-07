import { FaqTake } from "./take";

/** Hidden, not indexed: five takes on the homepage questions section, under the real hero. `?v=1..5`. */
export default async function FaqPreviewPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  return <FaqTake v={Number(v) || 1} />;
}
