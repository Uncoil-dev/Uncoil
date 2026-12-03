import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InviteScene, LinkErrorScene, RecoveryScene, inviteBeat, linkErrorBeat, recoveryBeat } from "./status-scenes";

describe("status scene labels", () => {
  it("names every part of each scene in text under the art", () => {
    const request = renderToStaticMarkup(<RecoveryScene stage="request" />);
    expect(request).toContain("Your inbox");
    expect(request).toContain("Locked until then");
    expect(renderToStaticMarkup(<RecoveryScene stage="reset" />)).toContain("Opens, new password");
    expect(renderToStaticMarkup(<InviteScene />)).toContain("A seat for you");
    const broken = renderToStaticMarkup(<LinkErrorScene />);
    expect(broken).toContain("Link broken");
    expect(broken).toContain("No changes made");
  });
});

describe("status scene beats", () => {
  it("opens the lock only on the reset page, and holds the finished state under reduced motion", () => {
    expect(recoveryBeat(4, false, true).open).toBe(true);
    expect(recoveryBeat(4, false, false).open).toBe(false);
    expect(recoveryBeat(0, true, true)).toEqual({ key: 0.88, open: true });
    expect(recoveryBeat(0, true, false).open).toBe(false);
  });

  it("seats the invited person once the envelope has arrived, and loops", () => {
    expect(inviteBeat(1, false).seated).toBe(false);
    expect(inviteBeat(4, false)).toEqual({ envelope: 1, seated: true });
    expect(inviteBeat(7.5, false).seated).toBe(false);
    expect(inviteBeat(0, true)).toEqual({ envelope: 1, seated: true });
  });

  it("keeps the link broken at every moment", () => {
    for (const t of [0, 1.3, 2.9, 5]) expect(linkErrorBeat(t, false).gap).toBeGreaterThanOrEqual(3);
    expect(linkErrorBeat(0, true)).toEqual({ gap: 4, spark: true });
  });
});
