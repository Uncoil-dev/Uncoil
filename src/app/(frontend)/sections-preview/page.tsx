import { Cause } from "@/components/marketing/home/real/cause";
import { Loop } from "@/components/marketing/home/real/loop";
import { Plumbing } from "@/components/marketing/home/real/plumbing";
import { RealScreens } from "@/components/marketing/home/real/screens";
import { Stack } from "@/components/marketing/home/real/stack";
import { Trust } from "@/components/marketing/home/real/trust";

/** Hidden, not indexed: homepage section candidates, built from real product screens. */
export default function SectionsPreviewPage() {
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <RealScreens />
      <Plumbing />
      <Loop />
      <Cause />
      <Stack />
      <Trust />
    </div>
  );
}
