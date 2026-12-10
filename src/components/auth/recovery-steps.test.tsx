import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RecoverySteps, currentStop } from "./recovery-steps";

describe("password reset steps", () => {
  it("lights the stop the visitor is on and sends an expired link back to the first stop", () => {
    expect(["request", "sent", "reset", "expired"].map((s) => currentStop(s as never))).toEqual([0, 1, 2, 0]);
    const html = renderToStaticMarkup(<RecoverySteps stage="sent" />);
    expect(html).toContain('aria-label="Step 2 of 3: Open the email"');
    expect(html.match(/data-state="(\w+)"/g)).toEqual(['data-state="done"', 'data-state="current"', 'data-state="next"']);
  });
});
