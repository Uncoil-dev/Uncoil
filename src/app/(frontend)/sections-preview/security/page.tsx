import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { Security } from "@/components/marketing/home/rounds/security";

/** Hidden, not indexed: the security section under the live hero. */
export default function SecurityPreview() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Hero />
      <PaperGround marks="secure">
        <Security />
      </PaperGround>
    </div>
  );
}
