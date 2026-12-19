import { expect, test } from "vitest";
import { splitInternalProjects } from "./internal-test";

test("flagged test projects, their ids and owners are split from the projects that count", () => {
  const projects = [
    { _id: "a", ownerId: "real" },
    { _id: "b", ownerId: "tester", isInternalTest: true },
    { _id: "c", clerkUserId: "legacy-tester", isInternalTest: true },
    { _id: "d", ownerId: "other", isInternalTest: false },
  ];
  const { counted, internalIds, internalOwners } = splitInternalProjects(projects);
  expect(counted.map((p) => p._id)).toEqual(["a", "d"]);
  expect([...internalIds]).toEqual(["b", "c"]);
  expect([...internalOwners]).toEqual(["tester", "legacy-tester"]);
});
