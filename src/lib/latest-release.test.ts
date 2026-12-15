import { describe, expect, it } from "vitest";
import { fetchLatestReleaseTag, parseReleaseTag } from "./latest-release";

describe("latest release", () => {
  it("accepts only vX.Y.Z tags", () => {
    expect(parseReleaseTag({ tag_name: "v0.21.0" })).toBe("v0.21.0");
    expect(parseReleaseTag({ tag_name: "sdk-v0.7.0" })).toBeNull();
    expect(parseReleaseTag(null)).toBeNull();
  });

  it("returns null when GitHub fails", async () => {
    expect(await fetchLatestReleaseTag((async () => new Response("no", { status: 403 })) as typeof fetch)).toBeNull();
    expect(await fetchLatestReleaseTag((async () => { throw new Error("down"); }) as typeof fetch)).toBeNull();
  });

  it("reads the tag from a good response", async () => {
    const ok = (async () => Response.json({ tag_name: "v1.2.3" })) as typeof fetch;
    expect(await fetchLatestReleaseTag(ok)).toBe("v1.2.3");
  });
});
