import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FreeAiUsedUp } from "./free-ai-used-up";

const run = () => {};

it("offers an own key to people who can add one, and sends others to an owner or admin", () => {
  for (const reason of ["account", "budget", "checks"] as const) {
    expect(renderToStaticMarkup(<FreeAiUsedUp reason={reason} onAddKey={run} />)).toContain("Add your own key</button>");
    const member = renderToStaticMarkup(<FreeAiUsedUp reason={reason} />);
    expect(member).not.toContain("<button");
    expect(member).toContain("An owner or admin can add an AI key");
  }
});

it("points to plans only for a limit that a plan raises", () => {
  expect(renderToStaticMarkup(<FreeAiUsedUp reason="checks" onPlans={run} />)).toContain("See plans");
  for (const reason of ["account", "budget"] as const) expect(renderToStaticMarkup(<FreeAiUsedUp reason={reason} onPlans={run} />)).not.toContain("See plans");
});
