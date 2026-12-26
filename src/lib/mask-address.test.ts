import { describe, expect, it } from "vitest";
import { isMasked, maskAddress, maskAddressesIn, maskEmail } from "./mask-address";

const cases = [
  ["https://hooks.slack.com/services/T0/B0/s3cret", "https://hooks.slack.com/services/••••"],
  ["https://contoso.webhook.office.com/webhookb2/s3cret@x/IncomingWebhook/y", "https://contoso.webhook.office.com/••••"],
  ["https://prod-12.westus.logic.azure.com:443/workflows/s3cret?sig=s3cret", "https://prod-12.westus.logic.azure.com:443/••••"],
  ["https://s3cret.m.pipedream.net", "https://••••.••••.pipedream.net/••••"],
  ["https://kqzvxwpbtr.requestcatcher.com/", "https://••••.requestcatcher.com/••••"],
  [" https://HOOKS.slack.com:443/services/T0/B0/s3cret", "https://hooks.slack.com:443/services/••••"],
  ["https://s3cret%2eexample.com/x", "https://••••/••••"],
  ["https://s3cret。example.com/x", "https://••••/••••"],
  ["https://user:s3cret@example.com?key=s3cret", "https://example.com/••••"],
  ["https:\\\\example.com\\s3cret", "https://example.com/••••"],
];

describe("maskAddress", () => {
  it.each(cases)("hides the secret part of %s and stays the same when masked again", (address, masked) => {
    expect(maskAddress(address)).toBe(masked);
    expect(maskAddress(masked)).toBe(masked);
    expect([isMasked(address), isMasked(masked), isMasked(` ${masked} `)]).toEqual([false, true, true]);
  });

  it("does not take an empty field, a repository or an edited masked address for a masked one", () => {
    for (const value of [undefined, "", "acme/api", "https://hooks.slack.com/services/••••x"]) expect(isMasked(value)).toBe(false);
  });

  it("hides addresses inside an error and the name part of an email", () => {
    expect(maskAddressesIn("error for url (https://example.com/s3cret): timed out")).toBe("error for url (https://example.com/•••• timed out");
    expect([maskEmail("boss@acme.com"), maskEmail("b@acme.com")]).toEqual(["b••••@acme.com", "••••@acme.com"]);
  });
});
