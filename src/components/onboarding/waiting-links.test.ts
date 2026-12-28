import { expect, it } from "vitest";
import { supportMailto } from "./waiting-links";

it("prefills the support email with the project id and region", () => {
  const params = new URLSearchParams(supportMailto("p1", "EU").split("?")[1]);
  expect(params.get("body")).toContain("Project ID: p1\nRegion: EU");
  expect(supportMailto("", "EU")).toContain(encodeURIComponent("Project ID: unknown"));
});
