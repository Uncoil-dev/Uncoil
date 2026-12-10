import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { meaningQuery, MeaningResultsView } from "./meaning-results";

const view = (state: Parameters<typeof MeaningResultsView>[0]["state"]) =>
  renderToStaticMarkup(createElement(MeaningResultsView, { query: "angry customer asking for a human", state, onOpen: () => {}, onClose: () => {} }));

describe("search by meaning", () => {
  it("is offered for plain words only, not for filters or a single word", () => {
    expect(meaningQuery("  angry   customer asking for a human ")).toBe("angry customer asking for a human");
    expect(meaningQuery("refund")).toBeNull();
    expect(meaningQuery("model:gpt-5 angry customer")).toBeNull();
    expect(meaningQuery("-env:prod angry customer")).toBeNull();
  });

  it("lists the closest traces with how close they are and which failed", () => {
    const html = view({ status: "done", searched: 300, costUsd: 0.0012, limit: 20, results: [{ runId: "r1", input: "Let me talk to a real person", hasError: true, score: 0.83 }] });
    expect(html).toContain("83%");
    expect(html).toContain("Let me talk to a real person");
    expect(html).toContain("failed");
    expect(html).toContain("300 newest traces compared · $0.0012");
  });

  it("shows the daily limit message from the server as an alert", () => {
    const html = view({ status: "error", message: "This project has used today's 20 searches by meaning." });
    expect(html).toContain('role="alert"');
    expect(html).toContain("used today&#x27;s 20 searches");
  });
});
