import { ClosingPreview } from "@/components/marketing/home/rounds/closing-preview";

/** Hidden, not indexed: five takes on the closing sign-up section, picked with ?v=1..5. */
export default async function ClosingPreviewPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  return <ClosingPreview v={Number(v) || 0} />;
}
