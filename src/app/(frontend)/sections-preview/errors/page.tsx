import { ErrorTakes } from "@/components/marketing/home/rounds/error-groups/preview";

/** Hidden, not indexed: five takes on the error groups section under the real hero. `?v=1..5` picks one. */
export default async function ErrorGroupsPreviewPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  return <ErrorTakes v={Number(v) || 0} />;
}
