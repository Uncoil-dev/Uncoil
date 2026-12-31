import { describe, expect, it } from "vitest";
import { askedOf, requestOf, type PromptStep } from "./fix-prompt-steps";

const step = (extra: Partial<PromptStep>): PromptStep => ({ spanId: "s", parentSpanId: "root", spanType: "llm_call", input: "", output: "", modelId: "", toolName: "", errorType: "", errorMessage: "", createdAt: "2026-01-01T00:00:00Z", ...extra });
const root = (input: unknown = "", extra: Partial<PromptStep> = {}) => step({ spanId: "root", parentSpanId: "", spanType: "run_end", input: typeof input === "string" ? input : JSON.stringify(input), ...extra });
const model = (input: unknown, extra: Partial<PromptStep> = {}) => step({ spanId: "m1", input: typeof input === "string" ? input : JSON.stringify(input), ...extra });
const user = (content: unknown) => ({ role: "user", content });
const fromModel = (input: unknown) => askedOf([root(), model(input)]);
const printed = (text: string, more = "") => `content='${text}' additional_kwargs={} response_metadata={}${more}`;

describe("askedOf", () => {
  it.each([
    ["a message list", [{ role: "system", content: "Be nice" }, user("Where is A1?")]],
    ["the newest of several turns", [user("Hi"), { role: "assistant", content: "Hello" }, user("Where is A1?")]],
    ["the person's message, not a tool result after it", [user("Where is A1?"), user([{ type: "tool_result", content: "[]" }])]],
    ["instructions next to the input", { instructions: "Be nice", input: "Where is A1?" }],
    ["a system text next to a prompt", { system: "Be nice", prompt: "Where is A1?" }],
    ["a prompt that is a message list", { prompt: [user([{ type: "text", text: "Where is A1?" }])] }],
    ["Gemini contents", { contents: [{ role: "user", parts: [{ text: "Where is A1?" }] }] }],
    ["printed LangChain messages", [[printed("Be nice"), printed("Where is A1?")]]],
    ["plain text", "Where is A1?"],
  ])("reads the question from %s", (_, input) => {
    expect(fromModel(input)).toEqual({ stepId: "m1", from: "model", text: "Where is A1?" });
  });

  it.each([
    ["only a picture", [user("Hi"), { role: "assistant", content: "Hello" }, user([{ type: "image_url", image_url: { url: "https://example.com/a.png" } }])]],
    ["a recording that was cut", '[{"role":"user","content":"Hi"},{"role":"assis'],
  ])("points to the step without repeating an older message when it holds %s", (_, input) => {
    expect(fromModel(input)).toEqual({ stepId: "m1", from: "model", text: "" });
  });

  it("prefers the run's own input and shows other arguments as recorded", () => {
    const own = (input: unknown) => askedOf([root(input), model([user("Rewritten")])]);
    expect(own(["Refund 1003"])).toEqual({ stepId: "root", from: "run", text: "Refund 1003" });
    expect(own({ messages: [user("Refund 1003")] })).toMatchObject({ text: "Refund 1003" });
    expect(own({ args: [], kwargs: { order: 1003 } })).toMatchObject({ text: '{"order":1003}' });
    // The chat is history here, so its last message is not passed off as the question.
    expect(own({ messages: [user("Hi")], question: "Refund 1003" })).toMatchObject({ text: '{"messages":[{"role":"user","content":"Hi"}],"question":"Refund 1003"}' });
  });

  it("passes over the call that writes the chat title", () => {
    const title = step({ spanId: "title", input: "Generate a short title for this chat" });
    expect(askedOf([root(), title, model([user("Where is A1?")])])).toMatchObject({ stepId: "m1" });
    expect(askedOf([root(), title])).toEqual({ stepId: null, why: "missing" });
  });

  it("tells text that was left out from text that was never sent", () => {
    const off = { metadata: '{"contentRecorded":false}' };
    expect(askedOf([root("", off), model("", off)])).toEqual({ stepId: null, why: "off" });
    expect(askedOf([root("[not captured]"), model("")])).toEqual({ stepId: null, why: "off" });
    expect(askedOf([root(), step({ spanType: "tool", input: '{"id":1}' })])).toEqual({ stepId: null, why: "missing" });
  });

  it("reads an agent step inside the run when neither the run nor a model step holds the question", () => {
    const agent = step({ spanId: "a1", spanType: "agent", input: JSON.stringify({ messages: [user("Where is A1?")] }) });
    expect(askedOf([root(), agent, model("")])).toEqual({ stepId: "a1", from: "agent", text: "Where is A1?" });
    expect(askedOf([root(), agent, model([user("Find A1")])])).toMatchObject({ from: "model" });
  });

  it("never calls a tool's input the question", () => {
    expect(askedOf([root({ id: 771 }, { spanType: "tool" })])).toBeNull();
  });

  it("keeps masks and hides a secret the step still holds", () => {
    expect(fromModel([user("Mail [REDACTED_EMAIL], password=hunter2secret")])).toMatchObject({ text: expect.stringMatching(/^Mail \[REDACTED_EMAIL\], password=\[REDACTED/) });
  });
});

it("gives the fix text the question from the same recorded shapes", () => {
  expect(requestOf([root(), model({ system: "Be nice", prompt: "Where is A1?" })])).toBe("Where is A1?");
  expect(requestOf([root(), model([[printed("Where is A1?")]])])).toBe("Where is A1?");
});
