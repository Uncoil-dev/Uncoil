import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Id } from "../../../convex/_generated/dataModel";
import { MemberKeyChoices, confirmLabel, removedMessage } from "./remove-member-dialog";

const id = (value: string) => value as Id<"projectApiKeys">;
const key = (value: string) => ({ _id: id(value), name: `Laptop ${value}`, last4: "ab12", projectId: "p" as Id<"projects">, projectName: "Support bot", lastUsedAt: null });
const render = (keys: Parameters<typeof MemberKeyChoices>[0]["keys"], kept: string[] = []) =>
  renderToStaticMarkup(<MemberKeyChoices keys={keys} kept={new Set(kept.map(id))} disabled={false} onToggle={() => {}} />);

describe("MemberKeyChoices", () => {
  it("ticks every key to begin with, and unticks the ones the admin keeps", () => {
    expect(render([key("a"), key("b")]).match(/checked=""/g)).toHaveLength(2);
    expect(render([key("a"), key("b")], ["b"]).match(/checked=""/g)).toHaveLength(1);
  });

  it("says what a revoked key does to the apps that use it", () => {
    expect(render([key("a")])).toContain("Apps that use a revoked key stop recording");
  });

  it("does not claim there are no keys while loading or when the server would not say", () => {
    expect(render(undefined)).toContain("Checking");
    expect(render(null)).toContain("could not check");
  });

  it("points out the main keys it cannot list, with and without extra keys", () => {
    expect(render([])).toContain("No extra keys to revoke");
    for (const keys of [[], [key("a")]]) expect(render(keys)).toContain("may still have the main key of a project they created or connected");
  });
});

describe("the button and result", () => {
  it("names how many keys go, before and after the person is out", () => {
    expect(confirmLabel(0, false, false)).toBe("Remove");
    expect(confirmLabel(2, false, false)).toBe("Remove and revoke 2 keys");
    expect(confirmLabel(1, true, false)).toBe("Revoke 1 key");
    expect(removedMessage("Sam", 0, 0)).toBe("Sam was removed.");
    expect(removedMessage("Sam", 1, 0)).toContain("1 key was revoked");
    expect(removedMessage("Sam", 0, 2)).toBe("Sam was removed. 2 keys they made still work.");
  });
});
