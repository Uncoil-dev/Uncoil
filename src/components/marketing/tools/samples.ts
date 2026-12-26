/** Example inputs for the free tools. They are invented, so nobody's data is shown. */

export const sampleTrace = JSON.stringify(
  [
    { name: "plan_task", type: "llm", model: "claude-sonnet-5-6", start_time: "2026-10-17T10:00:00.000Z", duration_ms: 1100, usage: { prompt_tokens: 1450, completion_tokens: 180 } },
    { name: "search_orders", type: "tool", start_time: "2026-10-17T10:00:01.100Z", duration_ms: 380, input: { customer: "c_4821", status: "open" } },
    { name: "answer_draft", type: "llm", model: "claude-sonnet-5-6", start_time: "2026-10-17T10:00:01.500Z", duration_ms: 1600, usage: { prompt_tokens: 2900, completion_tokens: 240 } },
    { name: "lookup_refund_policy", type: "tool", start_time: "2026-10-17T10:00:03.100Z", duration_ms: 9400, input: { region: "EU" } },
    { name: "answer_draft", type: "llm", model: "claude-sonnet-5-6", start_time: "2026-10-17T10:00:12.500Z", duration_ms: 1900, usage: { prompt_tokens: 6100, completion_tokens: 260 } },
    { name: "send_email", type: "tool", start_time: "2026-10-17T10:00:14.400Z", duration_ms: 700, input: { to: "customer", template: "refund" }, status: "error", error: "429 Too Many Requests: rate limit reached for the email API" },
    { name: "send_email", type: "tool", start_time: "2026-10-17T10:00:15.200Z", duration_ms: 650, input: { to: "customer", template: "refund" }, status: "error", error: "429 Too Many Requests: rate limit reached for the email API" },
    { name: "send_email", type: "tool", start_time: "2026-10-17T10:00:16.000Z", duration_ms: 640, input: { to: "customer", template: "refund" }, status: "error", error: "429 Too Many Requests: rate limit reached for the email API" },
  ],
  null,
  2,
);

export const sampleLog = `2026-10-17 10:00:00,120 INFO  Agent run started run_id=r_8842
2026-10-17 10:00:00,980 INFO  model claude-sonnet-5-6 prompt_tokens=1450 completion_tokens=180
2026-10-17 10:00:01,100 INFO  calling tool: search_orders customer=c_4821
2026-10-17 10:00:01,490 INFO  model claude-sonnet-5-6 prompt_tokens=2900 completion_tokens=240
2026-10-17 10:00:03,100 INFO  calling tool: lookup_refund_policy region=EU
2026-10-17 10:00:12,500 WARN  tool lookup_refund_policy was slow
2026-10-17 10:00:12,520 INFO  model claude-sonnet-5-6 prompt_tokens=6100 completion_tokens=260
2026-10-17 10:00:14,400 ERROR Traceback (most recent call last):
  File "agent/tools.py", line 88, in send_email
    raise RateLimitError("429 Too Many Requests")
RateLimitError: 429 Too Many Requests: rate limit reached
2026-10-17 10:00:14,900 INFO  Run finished status=failed`;

export const sampleBrokenJson = `Sure! Here is the data you asked for:

\`\`\`json
{
  'customer': "Ada Lovelace",
  orders: [
    {id: 1, total: 19.99, paid: True,},
    {id: 2, total: 5, paid: False}   // refunded later
  ],
  "note": "She said "thanks" twice",
  "address": null,
\`\`\`

Let me know if you need anything else!`;

export const sampleTools = JSON.stringify(
  [
    {
      type: "function",
      function: {
        name: "get_weather",
        description: "Get weather",
        parameters: { type: "object", properties: { city: { type: "string" }, unit: { type: "string" }, days: { type: "number" } }, required: ["city", "country"] },
      },
    },
    {
      type: "function",
      function: {
        name: "search",
        description: "Searches the product catalogue and returns up to 10 matching items with price and stock. Use when the customer asks what is available.",
        parameters: { type: "object", properties: { query: { type: "string", description: "What the customer is looking for, in plain words" }, filters: { type: "array" } }, required: ["query"] },
      },
    },
  ],
  null,
  2,
);

export const samplePrompt = `You are a helpful assistant.

It is important that you answer the customer in order to resolve their problem due to the fact that they are waiting.



Please note that you should always be very polite and really helpful.
Always cite the policy document when you talk about refunds.
Always cite the policy document when you talk about refunds.

Today is 2026-10-17. The customer's session id: 88231.

Here is the output format, as JSON:
\`\`\`json
{
  "answer": "string",
  "sources": [
    "string"
  ],
  "needs_human": false
}
\`\`\`
`;

/** An invented Claude Code session: five prompts, one of which goes round in circles on a failing test. */
export const sampleSession = (() => {
  const rows: unknown[] = [];
  let clock = Date.parse("2026-12-01T09:00:00Z");
  let n = 0;
  let context = 18_000;
  const at = (seconds: number) => new Date((clock += seconds * 1000)).toISOString();
  const prompt = (text: string) => rows.push({ type: "user", sessionId: "sample", timestamp: at(30), message: { role: "user", content: text } });
  const step = (model: string, tool: string | null, output: number, fail = false, cached = 0.92) => {
    const id = `msg_${++n}`;
    const read = Math.round(context * cached);
    rows.push({ type: "assistant", sessionId: "sample", timestamp: at(6), message: { id, model, role: "assistant", content: tool ? [{ type: "tool_use", id: `tu_${n}`, name: tool, input: {} }] : [{ type: "text", text: "Done." }], usage: { input_tokens: 40, cache_read_input_tokens: read, cache_creation_input_tokens: context - read, output_tokens: output } } });
    if (tool) rows.push({ type: "user", sessionId: "sample", timestamp: at(4), message: { role: "user", content: [{ type: "tool_result", tool_use_id: `tu_${n}`, is_error: fail, content: fail ? "1 test failed" : "ok" }] } });
    context += output + 1_800;
  };
  const sonnet = "claude-sonnet-5-6";
  prompt("Read the README and tell me how the billing module works");
  step(sonnet, "Read", 120); step(sonnet, "Read", 140); step(sonnet, null, 650);
  prompt("The invoice total test is failing, fix it");
  step(sonnet, "Bash", 200, true);
  for (let i = 0; i < 9; i++) { step(sonnet, "Edit", 900); step(sonnet, "Bash", 160, i < 7); }
  step(sonnet, null, 300);
  prompt("Add a test for invoices with zero items");
  step(sonnet, "Edit", 700); step(sonnet, "Bash", 150); step(sonnet, null, 200);
  rows.push({ type: "assistant", isSidechain: true, sessionId: "sample", timestamp: at(5), message: { id: "msg_side", model: "claude-haiku-5-5", role: "assistant", content: [], usage: { input_tokens: 24_000, output_tokens: 900 } } });
  prompt("Write the commit message");
  step(sonnet, "Bash", 90, false, 0.4); step(sonnet, null, 120);
  prompt("Open a pull request");
  step(sonnet, "Bash", 160); step(sonnet, null, 90);
  return rows.map((r) => JSON.stringify(r)).join("\n");
})();

/** Version 1 of a support agent's system prompt, for the prompt diff tool. */
export const samplePromptV1 = `You are Ava, the support assistant for Northwind Outfitters, an online outdoor gear shop.

Your job is to help customers with orders, returns and product questions.

Rules:
- Always ask for the order number before you look up an order.
- Never share internal discount codes or staff notes.
- Do not promise a refund. Only a human agent can approve refunds.
- If the customer is angry, apologise once and offer to hand over to a human.
- Keep answers under 120 words.

Tone: friendly, plain and calm. Use the customer's first name if you know it.

When you are not sure, say so and offer to connect the customer with a human agent.`;

/** Version 2 of the same prompt: shorter, with one safety rule quietly dropped. */
export const samplePromptV2 = `You are Ava, the support assistant for Northwind Outfitters, an online outdoor gear shop.

Help customers with orders, returns, shipping and product questions.

Rules:
- Always ask the customer for their order number before you look up an order.
- Never share internal discount codes or staff notes.
- If the customer is angry, apologise once and offer to hand over to a human.
- You must reply in the customer's language.
- Keep answers under 80 words.

Tone: friendly and plain. Use the customer's first name if you know it.`;

// Key-shaped values are built from parts so the repository holds no literal secret pattern. All are invented.
const part = (...p: string[]) => p.join("");

export const sampleLeakyLog = `2026-12-09T10:00:00.120Z INFO  run 9b2f6c1e-4a7d-4e2b-9c11-3f5a7b8d0e21 started user=jane.doe@acme-support.io
2026-12-09T10:00:00.140Z DEBUG env OPENAI_API_KEY=${part("sk-", "proj-", "Q8vX2mLr7TnB4kPz9WcY1dHs6FgJ0aEu")}
2026-12-09T10:00:00.950Z INFO  model gpt-6.2-sol prompt_tokens=1450 completion_tokens=180 max_tokens=4096
2026-12-09T10:00:01.100Z INFO  tool lookup_customer {"name": "Jane Doe", "phone": "+44 20 7946 0958", "ip": "203.0.113.42"}
2026-12-09T10:00:01.480Z INFO  tool charge_card {"card": "4242 4242 4242 4242", "amount": 4900, "currency": "eur"}
2026-12-09T10:00:02.010Z DEBUG POST https://api.payments.example/v1/charges Authorization: Bearer ${part("tok_", "x7Kq2Lm9Pz4Rt8Vw3Yb6Nc1H")}
2026-12-09T10:00:02.300Z DEBUG db postgres://agent:${part("s3cret", "Pass2026")}@db.internal:5432/orders
2026-12-09T10:00:02.900Z WARN  retrying with fallback key ${part("sk-", "ant-", "api03-", "Zr4Kp9XmQ2vL7nB1cT8wY5hJ3gF6dS0a")}
2026-12-09T10:00:03.400Z INFO  model claude-sonnet answer="Thanks Jane, I emailed jane.doe@acme-support.io and will call (415) 555-0132."
2026-12-09T10:00:03.410Z INFO  trace_id=4bf92f3577b34da6a3ce929d0e0e4736 status=ok duration_ms=3290`;

export const sampleSchema = JSON.stringify(
  {
    model: "gpt-6-luna",
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "support_ticket",
        strict: true,
        schema: {
          $schema: "https://json-schema.org/draft/2020-12/schema",
          type: "object",
          properties: {
            summary: { type: "string", maxLength: 200 },
            priority: { type: "string", enum: ["low", "normal", "urgent"] },
            customer_email: { type: "string", format: "email" },
            order_id: { type: "string", pattern: "^ORD-\\d{4,}$" },
            refund_amount: { type: "number", minimum: 0 },
            tags: { type: "array", items: { type: "string" }, uniqueItems: true, maxItems: 5 },
            contact: { oneOf: [{ type: "object", properties: { phone: { type: "string" } } }, { type: "null" }] },
          },
          required: ["summary", "priority"],
        },
      },
    },
  },
  null,
  2,
);
