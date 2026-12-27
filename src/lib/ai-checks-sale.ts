import { AI_CHECKS_ON_SALE } from "@/lib/ai-check-packs";
import { hostedJudgesWork } from "@/lib/hosted-ai-ready";

/** Whether AI checks may be sold: never while sales are switched off, and otherwise only while the AI judges that use them get answers. */
export function aiChecksForSale(): Promise<boolean> {
  return AI_CHECKS_ON_SALE ? hostedJudgesWork() : Promise.resolve(false);
}
