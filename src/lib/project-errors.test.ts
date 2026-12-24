import assert from "node:assert/strict";
import test from "node:test";
import { ConvexError } from "convex/values";
import { MAX_PROJECT_NAME_LENGTH, memberLimitHint, projectCreateError, projectNameError } from "./project-errors.ts";
import { memberLimitMessage } from "./plan-limits.ts";

test("string ConvexError data becomes the message with an empty code", () => {
  assert.deepEqual(projectCreateError(new ConvexError("Plan limit reached")), {
    code: "",
    message: "Plan limit reached",
  });
});

test("object ConvexError data keeps its code and message", () => {
  const err = new ConvexError({ code: "LIMIT", message: "Too many projects" });
  assert.deepEqual(projectCreateError(err), { code: "LIMIT", message: "Too many projects" });
});

test("object ConvexError data without fields falls back", () => {
  assert.deepEqual(projectCreateError(new ConvexError({})), {
    code: "",
    message: "Project creation failed.",
  });
  assert.deepEqual(projectCreateError(new ConvexError({ code: "X" }), "Custom"), {
    code: "X",
    message: "Custom",
  });
});

test("plain errors use their own message", () => {
  assert.deepEqual(projectCreateError(new Error("boom")), { code: "", message: "boom" });
});

test("a raw Convex server trace is replaced by the fallback", () => {
  const raw = "[CONVEX M(projects:createProject)] [Request ID: 4da18f2] Server Error Called by client";
  assert.deepEqual(projectCreateError(new Error(raw)), { code: "", message: "Project creation failed." });
});

test("unknown values use the fallback", () => {
  assert.deepEqual(projectCreateError("oops"), { code: "", message: "Project creation failed." });
  assert.deepEqual(projectCreateError(null, "Nope"), { code: "", message: "Nope" });
});

test("project_limit errors carry a pricing hint and other codes do not", () => {
  const limit = projectCreateError(new ConvexError({ code: "project_limit", message: "Project limit reached" }));
  assert.deepEqual(limit.hint, { href: "/pricing", label: "See plans" });
  assert.equal(projectCreateError(new ConvexError({ code: "LIMIT", message: "x" })).hint, undefined);
});

test("a refused invitation gets the same pricing hint and other team messages do not", () => {
  for (const limit of [1, 3]) assert.deepEqual(memberLimitHint(memberLimitMessage(limit, limit)!), { href: "/pricing", label: "See plans" });
  assert.equal(memberLimitHint("Could not create the invitation."), undefined);
});

test("a project name over the length limit is refused before it is sent", () => {
  assert.equal(projectNameError("my-first-agent"), "");
  assert.equal(projectNameError("a".repeat(MAX_PROJECT_NAME_LENGTH)), "");
  assert.match(projectNameError("a".repeat(MAX_PROJECT_NAME_LENGTH + 1)), /100 characters or fewer/);
  assert.equal(projectNameError("   "), "Enter a project name.");
});
