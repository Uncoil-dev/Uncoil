import type { Answer } from "../types";

export const stopRunawayAgentOverspending: Answer = {
  slug: "stop-runaway-agent-overspending",
  question: "How do I stop a runaway AI agent from overspending mid-run?",
  title: "Stopping a runaway agent from overspending mid-run",
  answer:
    "Wrap your model calls in the SDK's orchestrate call with the policy in enforce mode and a per-run or per-day cost ceiling. Before each call the SDK asks Uncoil whether the run is still under its ceiling, and it stops the call if not.",
  steps: [
    { heading: "Record cost on your calls", body: "The ceiling counts cost you report, so pass a calculateCost function with your own rates. Uncoil never guesses a price." },
    { heading: "Set a ceiling", body: "Set maxCostPerRun, maxCostPerDay or both in dollars, and set enforcementMode to enforce. In observe mode nothing is stopped." },
    { heading: "Call through orchestrate", body: "Each attempt first checks the ceiling with Uncoil (POST /api/orchestration/check-cost). The check is shared across all instances of your agent." },
    { heading: "Handle the stop", body: "When a ceiling is reached the call is blocked and a span marked as blocked is recorded. Catch the error in your agent loop and end the run." },
  ],
  code: [
    {
      label: "TypeScript",
      text: `import { UncoilClient, CostCeilingError } from "@uncoil.dev/sdk";

const uncoil = new UncoilClient();
const policy = {
  enforcementMode: "enforce" as const,
  maxCostPerRun: 0.5,
  maxCostPerDay: 20,
  fallbackChain: [],
  retryPolicy: { maxAttempts: 2, backoffMs: 1000, backoffMultiplier: 2, retryableErrors: ["timeout", "5xx"] },
};

try {
  await uncoil.orchestrate({ policy, model, runId, call, calculateCost });
} catch (err) {
  if (err instanceof CostCeilingError) {
    // err.daily, err.currentCost and err.ceiling say which limit was hit.
    return;
  }
  throw err;
}`,
    },
  ],
  points: [
    { heading: "The error", body: "The TypeScript SDK throws CostCeilingError with daily, currentCost and ceiling. The Python SDK raises a plain Exception whose message starts with \"Cost ceiling reached\"." },
    { heading: "Fallback models", body: "If your policy lists fallback models, a blocked call moves on to the next model before the error is thrown." },
    { heading: "If the check cannot be reached", body: "A failed or unreachable check lets the call through and marks the span as fail-open, so your agent is not blocked by a network problem." },
    { heading: "A ceiling is not an alert", body: "The ceiling stops calls as they happen. An alert rule only tells you about spend after it passes a limit." },
  ],
  link: { href: "/docs/resilience-testing", label: "Read about resilience testing" },
  related: [
    { href: "/docs/alerts", label: "Alerts" },
    { href: "/docs/costs", label: "Track model cost" },
    { href: "/answers/alert-when-ai-agent-spends-too-much", label: "Get alerted when an agent spends too much" },
  ],
};
