import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReceiptScene } from "./checkout-shell";
import { PlanCheckoutView } from "./plan-checkout-view";

describe("ReceiptScene", () => {
  it("prints the plan name, its lines and the total, and labels the figure", () => {
    const html = renderToStaticMarkup(
      <ReceiptScene label="Your order · Pro" heading="Pro" rows={[{ text: "500k spans / month" }, { text: "Make your login", state: "next" }]} totalLabel="Per month" total="$19" caption="Receipt preview for the Pro plan." />,
    );
    expect(html).toContain("Pro");
    expect(html).toContain("500k spans / month");
    expect(html).toContain("$19");
    expect(html).toContain("Per month");
    expect(html).toContain("Next");
    expect(html).toContain('aria-label="Receipt preview for the Pro plan."');
  });

  it("adds a Paid stamp only when asked, hidden from assistive tech", () => {
    const props = { label: "l", heading: "h", rows: [{ text: "a" }], totalLabel: "t", total: "$1", caption: "c" };
    expect(renderToStaticMarkup(<ReceiptScene {...props} />)).not.toContain("receipt-stamp");
    expect(renderToStaticMarkup(<ReceiptScene {...props} stamp="Paid" />)).toMatch(/aria-hidden="true"[^>]*receipt-stamp/);
  });
});

describe("PlanCheckoutView", () => {
  it("says tax comes on top while Stripe opens and when the person has to press the button", () => {
    for (const busy of [true, false]) {
      const html = renderToStaticMarkup(
        <PlanCheckoutView planName="Pro" interval="monthly" heading="h" total="$19" per="a month" spans="200k" projects="3" message="m" busy={busy} action={{ kind: "button", onClick: () => {}, label: "Pay $19 a month" }} />,
      );
      expect(html).toContain("a month, plus any tax");
    }
  });
});
