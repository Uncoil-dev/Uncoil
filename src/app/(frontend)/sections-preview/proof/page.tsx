import { Hero } from "@/components/marketing/home/hero";
import { ProofStrip } from "@/components/marketing/home/rounds/proof-strip";

/** Hidden, not indexed: the four-facts strip under the live hero. */
export default function ProofPreview() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Hero />
      <ProofStrip />
    </div>
  );
}
