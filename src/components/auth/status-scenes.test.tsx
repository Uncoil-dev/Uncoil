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
    expect(recoveryBeat(0, true, true)).toEqual({ key: 0.88, open: true, mail: 1 });
    expect(recoveryBeat(0, true, false).open).toBe(false);
  });

  it("sends the invited person from the door once the envelope has arrived, seats them, and loops", () => {
    expect(inviteBeat(1, false)).toMatchObject({ walker: 0, seated: false });
    expect(inviteBeat(3.5, false).walker).toBeGreaterThan(0);
    expect(inviteBeat(3.5, false).seated).toBe(false);
    expect(inviteBeat(5.5, false)).toMatchObject({ envelope: 1, walker: 1, seated: true });
    expect(inviteBeat(7.5, false).seated).toBe(false);
    expect(inviteBeat(0, true)).toEqual({ envelope: 1, walker: 0.5, seated: false });
  });

  it("flies the reset email into the inbox before the key leaves it, on the request page only", () => {
    expect(recoveryBeat(0.9, false, false).mail).toBeLessThan(1);
    expect(recoveryBeat(1, false, false).key).toBe(0);
    expect(recoveryBeat(0.5, false, true)).toMatchObject({ mail: 1 });
    expect(recoveryBeat(0.5, false, true).key).toBeGreaterThan(0);
  });

  it("keeps the link broken at every moment", () => {
    for (const t of [0, 1.3, 2.9, 5]) expect(linkErrorBeat(t, false).gap).toBeGreaterThanOrEqual(3);
    expect(linkErrorBeat(0, true)).toEqual({ gap: 4, walk: 0 });
  });
});
