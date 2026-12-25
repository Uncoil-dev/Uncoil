// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { describeBreach } from "../../../../../convex/alertMetrics";
import { Live } from "./live";

it("shows the alert in the words the product sends for a rule that exists", () => {
  const html = renderToStaticMarkup(createElement(Live));
  const rule = { name: "Failed runs above 5", metric: "failed_runs", threshold: 5, windowMinutes: 60 } as const;
  for (const [heading, failed] of [["Alert", 9], ["Back to normal", 1]] as const) {
    expect(html).toContain(`>${heading}: ${rule.name}<`);
    expect(html).toContain(`>${describeBreach(rule, failed).replace(`${rule.name}: `, "")}<`);
  }
});
