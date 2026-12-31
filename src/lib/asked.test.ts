import { describe, expect, it } from "vitest";
import { cutText } from "../../packages/ts-sdk/src/cut";
import { redactString } from "./redaction";
import { askedOf, requestOf, stepsBefore, type PromptStep } from "./fix-prompt-steps";

const step = (extra: Partial<PromptStep>): PromptStep => ({ spanId: "s", parentSpanId: "root", spanType: "llm_call", input: "", output: "", modelId: "", toolName: "", errorType: "", errorMessage: "", createdAt: "2026-01-01T00:00:00Z", ...extra });
const root = (input: unknown = "", extra: Partial<PromptStep> = {}) => step({ spanId: "root", parentSpanId: "", spanType: "run_end", input: typeof input === "string" ? input : JSON.stringify(input), ...extra });
const model = (input: unknown, extra: Partial<PromptStep> = {}) => step({ spanId: "m1", input: typeof input === "string" ? input : JSON.stringify(input), ...extra });
const user = (content: unknown) => ({ role: "user", content });
const fromModel = (input: unknown) => askedOf([root(), model(input)]);
const printed = (text: string, more = "") => `content='${text}' additional_kwargs={} response_metadata={}${more}`;

/** Input as the SDK sends it when it is too long. */
const sentShort = (input: unknown) => cutText(JSON.stringify(input), 10_000);
const LONG = `Be nice. ${"rule ".repeat(8_000)}`;

describe("a prompt the SDK shortened", () => {
  it.each([
    ["a message list", [{ role: "system", content: LONG }, user("Where is A1?")]],
    ["a list with an older turn", [{ role: "system", content: LONG }, user("Hi"), { role: "assistant", content: LONG }, user("Where is A1?")]],
    ["instructions next to the input", { instructions: LONG, input: "Where is A1?" }],
    ["Gemini contents", { config: { systemInstruction: LONG }, contents: [{ role: "user", parts: [{ text: "Where is A1?" }] }] }],
    ["printed LangChain messages", [[printed(LONG), printed("Where is A1?")]]],
  ])("still says what was asked in %s", (_, input) => {
    expect(fromModel(sentShort(input))).toEqual({ stepId: "m1", from: "model", text: "Where is A1?" });
  });

  it("still names the newest question when only tool work came after it", () => {
    const work = Array.from({ length: 50 }, (_, i) => ({ role: i % 2 ? "tool" : "assistant", content: `step ${i} ${"d ".repeat(400)}` }));
    expect(fromModel(sentShort([{ role: "system", content: LONG }, user("Hi"), { role: "assistant", content: "Hello" }, user("Where is A1?"), ...work]))).toMatchObject({ text: "Where is A1?" });
  });

  it("gives the fix text the question and says that the instructions were cut", () => {
    const input = sentShort([{ role: "system", content: LONG }, user("Where is A1?")]);
    const failing = step({ spanId: "t1", spanType: "tool", toolName: "find_order", input: '{"id":"A1"}', errorType: "TypeError", errorMessage: "no such order", createdAt: "2026-01-01T00:00:02Z" });
    const steps = [root(), model(input, { modelId: "gpt-x", output: "Let me look" }), failing];
    expect(requestOf(steps)).toBe("Where is A1?");
    expect(stepsBefore(steps, failing, "Where is A1?")(4_000)).toMatch(/instructions: Be nice\.[\s\S]*output: Let me look/);
  });

  it("is still cleaned and read as JSON on the server", () => {
    const text = redactString(sentShort([{ role: "system", content: LONG }, user('My password: "hunter2hunter2" fails')]));
    expect(text).not.toContain("hunter2");
    expect(JSON.parse(text)).toHaveLength(2);
  });
});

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
    expect(askedOf([root(), { ...title, metadata: '{"internal":true}' }])).toEqual({ stepId: null, why: "missing" });
  });

  it("shows a lone question that only sounds like a title call", () => {
    expect(askedOf([root(), model([user("Write a title for my blog post about bikes")])])).toEqual({ stepId: "m1", from: "model", text: "Write a title for my blog post about bikes" });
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

describe("the fix text next to the Asked line", () => {
  it("keeps what a later model call was given when its input is a prompt", () => {
    const later = model({ prompt: "Order 1003 has status null. Decide." }, { spanId: "m2", output: "refund", createdAt: "2026-01-01T00:00:01Z" });
    const failing = step({ spanId: "t1", spanType: "tool", toolName: "refund", errorType: "Error", createdAt: "2026-01-01T00:00:02Z" });
    expect(stepsBefore([root(), model([user("Refund 1003")]), later, failing], failing, "Refund 1003")(4000)).toContain("Order 1003 has status null. Decide.");
  });

  it("keeps the whole run input when a prompt stands next to the question", () => {
    expect(requestOf([root({ prompt: "You are a planner", question: "Where is A1?" })])).toContain("Where is A1?");
  });

  it("does not offer the last line of a printed chat as the request to run again", () => {
    expect(requestOf([root(), model([[printed("Refund 1003"), printed("Sure?"), printed("yes")]])])).toBe("");
  });
});
