import { expect, test } from "vitest";
import { decodeValues } from "@/components/dashboard/tracing/facet-filter";
import { savedViewQuery } from "./saved-view-state";
import { STARTER_VIEWS } from "./starter-views";

test("starter views only use filters the Tracing page keeps and can be saved as custom views", () => {
  for (const view of STARTER_VIEWS) expect(savedViewQuery(view.query)).toEqual(view.query);
});

test("the LLM errors view matches every spelling of a model call", () => {
  const llm = STARTER_VIEWS.find((view) => view.id === "llm-errors")!;
  expect(llm.query.status).toBe("error");
  expect(decodeValues(llm.query.spanType)).toEqual(["llm", "llm_call", "generation", "chat"]);
});
