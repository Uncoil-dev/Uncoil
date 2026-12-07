import { expect, test } from "vitest";
import { selectNudgeDue } from "./setupNudge";

const HOUR = 60 * 60_000;
const now = Date.UTC(2026, 11, 7, 12);
const aged = (hours: number) => ({ createdAt: now - hours * HOUR });

test("selects only projects 24 to 72 hours old, boundaries included", () => {
  const projects = [
    { id: "young", ...aged(23.99) },
    { id: "min", ...aged(24) },
    { id: "mid", ...aged(48) },
    { id: "max", ...aged(72) },
    { id: "old", ...aged(72.01) },
  ];
  expect(selectNudgeDue(projects, now).map((p) => p.id)).toEqual(["min", "mid", "max"]);
});

test("skips projects with a run, a previous nudge, or an unsubscribed owner", () => {
  const projects = [
    { id: "ran", ...aged(30), firstRunAt: now - 2 * HOUR },
    { id: "nudged", ...aged(30), nudgedAt: now - HOUR },
    { id: "unsub", ...aged(30), ownerEmailOptIn: false },
    { id: "optedIn", ...aged(30), ownerEmailOptIn: true },
    { id: "unknown", ...aged(30) },
  ];
  expect(selectNudgeDue(projects, now).map((p) => p.id)).toEqual(["optedIn", "unknown"]);
});
