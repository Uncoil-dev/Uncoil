import { AlertsPreview } from "@/components/marketing/home/alerts/preview";

/** Hidden, not indexed: the alerts section takes, each under the real hero. Pick one with ?v=1 to ?v=5. */
export default async function AlertsPreviewPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  return (
    <main id="main-content" className="min-h-screen bg-[#090909]">
      <AlertsPreview v={Number(v) || 0} />
    </main>
  );
}
