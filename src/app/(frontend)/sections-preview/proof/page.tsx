import { Hero } from "@/components/marketing/home/hero";
import { SpotlightTour } from "@/components/marketing/home/rounds/spotlight-tour";
import { ProofStrip } from "@/components/marketing/home/rounds/proof-strips";
import { loadRepoProof } from "@/components/marketing/home/rounds/repo-proof";

export const revalidate = 3600;

/** Hidden, not indexed: the proof strip under the real hero, one take per `?v=1..5`. */
export default async function ProofPreviewPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const [{ v }, proof] = await Promise.all([searchParams, loadRepoProof()]);
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <Hero />
      <ProofStrip v={Number(v) || 1} proof={proof} />
      <SpotlightTour />
    </div>
  );
}
