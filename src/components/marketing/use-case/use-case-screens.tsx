import type { ReactNode } from "react";
import type { ProductFeatureSlug } from "@/lib/product-features";
import { Shot } from "@/components/marketing/home/rounds/shot";

const TRACE = "/images/product-screens/trace-2.webp";
const ERROR = "/images/product-screens/trace-error-2.webp";
const TREE = "/images/product-screens/trace-tree-2.webp";
const COSTS = "/images/product-screens/costs-2.webp";
const GROUPS = "/images/product-screens/error-groups-2.webp";
const TRACING = "/images/product-screens/tracing-2.webp";
const ALERTS = "/images/product-screens/alerts-2.webp";
const SCORES = "/images/product-screens/scores-2.webp";

const BACK = "border-2 border-[#eceae3]/25";
const FRONT = "absolute -bottom-8 -right-3 border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-right-8";

/** A wide real screen at the back and, in front of it and larger, the part that answers the question, marked in yellow. */
function Layered({ back, front, width = "68%" }: { back: ReactNode; front: ReactNode; width?: string }) {
  return (
    <div className="relative mb-8">
      {back}
      <div className={FRONT} style={{ width }}>
        {front}
      </div>
    </div>
  );
}

/**
 * What each product page looks like in the demo project, as real screens cut to the part a use
 * case leans on. Every use case's three screens come from here, so no page shows a made-up panel.
 */
export const SCREENS: Record<ProductFeatureSlug, ReactNode> = {
  "trace-viewer": (
    <Layered
      back={<Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 0, w: 2000, h: 958 }} alt="A failed run in the trace view: its steps on the left and the failed step's error on the right." className={BACK} />}
      front={<Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 400, w: 1070, h: 400 }} mark={{ x: 6, y: 634, w: 1058, h: 72 }} alt="The run's steps in order, with the failed lookup_order step marked." />}
    />
  ),
  "tool-calls": (
    <Layered
      back={<Shot src={TRACE} w={2000} h={958} crop={{ x: 1070, y: 190, w: 930, h: 768 }} alt="The step panel of a failed tool call." className={BACK} />}
      width="78%"
      front={<Shot src={ERROR} w={1051} h={750} crop={{ x: 0, y: 0, w: 1051, h: 560 }} mark={{ x: 8, y: 336, w: 1035, h: 212 }} alt="The tool call's error and the exact arguments it was called with." />}
    />
  ),
  "llm-calls": (
    <Layered
      back={<Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 0, w: 1070, h: 800 }} alt="A run with two model calls among its steps." className={BACK} />}
      front={<Shot src={TREE} w={1263} h={691} crop={{ x: 0, y: 230, w: 1263, h: 461 }} mark={{ x: 0, y: 600, w: 1263, h: 70 }} alt="Each model call with its time, cost, share of the run and tokens: gpt-4.1 took 1.22 s and $0.00307." />}
    />
  ),
  "cost-dashboard": (
    <Layered
      back={<Shot src={COSTS} w={2000} h={1101} crop={{ x: 26, y: 110, w: 1948, h: 500 }} alt="The Costs page: $78.97 total, cost per trace and per day, and cost per day as bars." className={BACK} />}
      width="72%"
      front={<Shot src={COSTS} w={2000} h={1101} crop={{ x: 1014, y: 636, w: 960, h: 442 }} mark={{ x: 1020, y: 700, w: 948, h: 92 }} alt="Spend by agent: support-agent $45.97, order-status $11.19, onboarding-helper $1.26, refund-agent $20.55." />}
    />
  ),
  failures: (
    <Layered
      back={<Shot src={TRACING} w={2000} h={985} crop={{ x: 398, y: 175, w: 1575, h: 360 }} alt="Tracing: a 5.3% error rate and runs over time with the failed ones stacked on top." className={BACK} />}
      width="80%"
      front={<Shot src={GROUPS} w={1488} h={824} crop={{ x: 0, y: 0, w: 1488, h: 450 }} mark={{ x: 6, y: 258, w: 1476, h: 186 }} alt="Error groups: one row per cause with how many traces hit it and the release it started in." />}
    />
  ),
  reports: (
    <Layered
      back={<Shot src={TRACING} w={2000} h={985} crop={{ x: 398, y: 175, w: 1575, h: 360 }} alt="Project totals: traces, error rate, latency, total cost and tokens." className={BACK} />}
      width="76%"
      front={<Shot src={COSTS} w={2000} h={1101} crop={{ x: 26, y: 636, w: 960, h: 360 }} mark={{ x: 32, y: 700, w: 948, h: 92 }} alt="Spend by model: gpt-4.1 $63.00, claude-sonnet-4-5 $12.22, gpt-4.1-mini $3.75." />}
    />
  ),
  "runtime-control": (
    <div className="relative mb-8">
      <Shot src={ALERTS} w={2000} h={952} crop={{ x: 26, y: 160, w: 1540, h: 280 }} mark={{ x: 30, y: 382, w: 1532, h: 56 }} alt="Alert rules, including daily spend over $12 sent to a finance webhook." className={BACK} />
      <pre className="relative -mb-8 ml-auto mt-6 w-[78%] overflow-x-auto border-2 border-[#090909] bg-[#eceae3] p-5 font-mono text-[14px] leading-7 text-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:-mr-6">{`traceAgent(run, {
  name: "support-agent",
  guard: "safe", // $5 a run, 100 steps
});`}</pre>
    </div>
  ),
  "evaluation-engine": (
    <Layered
      back={<Shot src={TRACE} w={2000} h={958} crop={{ x: 0, y: 0, w: 2000, h: 958 }} alt="A run in the trace view." className={BACK} />}
      width="86%"
      front={<Shot src={SCORES} w={2416} h={660} crop={{ x: 0, y: 0, w: 2416, h: 660 }} mark={{ x: 34, y: 316, w: 2350, h: 66 }} alt="Scores on the demo project: answer is correct 0.91 from a model judge, resolved without a human 0.84 from a rule." />}
    />
  ),
  lifecycle: (
    <Layered
      back={<Shot src={TRACING} w={2000} h={985} crop={{ x: 398, y: 175, w: 1575, h: 360 }} alt="Runs over time, ok and with errors stacked." className={BACK} />}
      width="80%"
      front={<Shot src={TRACING} w={2000} h={985} crop={{ x: 398, y: 600, w: 1575, h: 300 }} mark={{ x: 404, y: 600, w: 1563, h: 160 }} alt="Error groups with the release each one started in and the latest release it was seen in." />}
    />
  ),
};
