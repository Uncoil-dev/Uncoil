import { getFunctionName } from "convex/server";
import { describe, expect, it } from "vitest";
import { warmSettingsPage } from "./settings-queries";
import type { SettingsPageId } from "@/lib/settings-pages";

function warmed(page: SettingsPageId, clerkOrgId: string | null) {
  const names: string[] = [];
  warmSettingsPage({ prewarmQuery: ({ query }) => { names.push(getFunctionName(query)); } }, page, { _id: "p1", clerkOrgId });
  return names;
}

describe("loading a settings page ahead", () => {
  it("asks for seats in a workspace, and for places to move to in a personal project", () => {
    expect(warmed("members", "org1")).toEqual(["billing:getMySeatLimit"]);
    expect(warmed("members", null)).toEqual(["projectMoves:targets"]);
  });
});
