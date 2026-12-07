import { SetupPreview } from "./setup-preview";

/** Hidden, not indexed: five takes on the homepage setup section, under the real hero. `?v=1..5` picks one. */
export default async function SetupPreviewPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  return <SetupPreview v={Number(v) || 1} />;
}
