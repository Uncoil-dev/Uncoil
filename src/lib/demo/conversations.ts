/**
 * What the public demo's customers ask, and what the agent answers.
 *
 * Every reply sits under the question it answers, together with the facts its tools return, so an answer can never be
 * paired with another question and never says something the steps above it do not show. `{order}` becomes the run's
 * order number. Replies stay within two sentences, which is what the newest support prompt asks for.
 */

export type DemoReply = {
  answer: string;
  /** The help article search_docs finds first, with the text the answer is based on. */
  article?: { title: string; text: string };
  /** What lookup_order returns next to the order number. */
  order?: Record<string, string | number | boolean>;
  /** What issue_refund is asked for and what it returns. */
  refund?: { reason: string; amount: "full" | "duplicate_charge"; result?: Record<string, string | boolean> };
  /** What update_account is asked to change and what it returns. */
  account?: { change: Record<string, string>; result: Record<string, string | boolean> };
  /** What create_ticket returns next to the ticket number. */
  ticket?: Record<string, string>;
};

export type DemoConversation = { question: string; replies: DemoReply[] };

const REFUND_TIME = "The money should be back on your card within 5 business days.";

export const DEMO_CONVERSATIONS: Record<string, DemoConversation[]> = {
  help_question: [
    { question: "How do I change the email address on my account?", replies: [{
      answer: "Go to Settings → Account, enter the new address and save. We'll send a confirmation link to it, and the change takes effect when you open that link.",
      article: { title: "Change your email address", text: "Settings → Account → Email. The change takes effect when the confirmation link sent to the new address is opened." },
    }] },
    { question: "Do you offer an annual plan and what does it save?", replies: [{
      answer: "Yes, annual plans are billed once a year and save about 20% compared with paying monthly. You can switch under Billing → Plan at any time.",
      article: { title: "Annual and monthly billing", text: "Annual plans are billed once a year and cost about 20% less than monthly. Switch under Billing → Plan at any time." },
    }] },
    { question: "Can I add a teammate without paying for a full seat?", replies: [{
      answer: "Yes, teammates you invite as viewers are free. Only people who can edit count as paid seats.",
      article: { title: "Roles and seats", text: "Viewers are free. People who can edit count as paid seats." },
    }] },
    { question: "Where do I find my invoices?", replies: [{
      answer: "Your invoices are under Billing → History. Each one can be downloaded as a PDF.",
      article: { title: "Find your invoices", text: "Billing → History lists every invoice with a PDF download." },
    }] },
    { question: "How long do you keep my data after I cancel?", replies: [{
      answer: "We keep your data for 30 days after your plan ends, so you can come back or export it. After that it is deleted for good.",
      article: { title: "What happens to your data when you cancel", text: "Data is kept for 30 days after the plan ends, then permanently deleted. Exports work during those 30 days." },
    }] },
    { question: "Is there a way to export everything as a CSV?", replies: [{
      answer: "Yes, go to Settings → Export, choose CSV and select all data. We'll email you a download link when the file is ready.",
      article: { title: "Export your data", text: "Settings → Export offers CSV and JSON, for all data or one table. A download link is emailed when the file is ready." },
    }] },
    { question: "How do I turn on two-factor sign in?", replies: [{
      answer: "Go to Settings → Security, choose Two-factor sign in and scan the QR code with your authenticator app. Save the backup codes in case you lose your phone.",
      article: { title: "Set up two-factor sign in", text: "Settings → Security → Two-factor sign in. Scan the QR code with an authenticator app, then save the backup codes." },
    }] },
    { question: "What happens when I go over my monthly limit?", replies: [{
      answer: "Nothing is cut off: we email you at 80% and 100% of the limit, and extra usage is added to your next invoice. You can set a hard stop under Billing → Limits.",
      article: { title: "Monthly limits and extra usage", text: "Emails go out at 80% and 100%. Extra usage is added to the next invoice unless a hard stop is set under Billing → Limits." },
    }] },
    { question: "Can I connect the app to Slack?", replies: [{
      answer: "Yes, open Settings → Integrations, choose Slack and pick the channel for notifications. You need to be an admin of the workspace to connect it.",
      article: { title: "Connect Slack", text: "Settings → Integrations → Slack, then pick a channel. Only workspace admins can connect it." },
    }] },
    { question: "Why does the dashboard say my key is invalid?", replies: [{
      answer: "That message means the key was deleted, replaced or copied with a character missing. Create a new one under Settings → API keys and paste it in full.",
      article: { title: "\"Invalid key\" message", text: "Shown when a key was deleted, replaced or not copied in full. Create a new key under Settings → API keys." },
    }] },
  ],
  order_status: [
    { question: "Where is my order {order}? It was meant to arrive Tuesday.", replies: [
      { answer: "I'm sorry, {order} is running late. It is with DHL now and should reach you within two days.", order: { status: "delayed", carrier: "DHL", eta_days: 2 } },
      { answer: "I'm sorry, {order} left our warehouse later than planned. DHL has it out for delivery today.", order: { status: "out_for_delivery", carrier: "DHL", left_warehouse: "late", eta_days: 0 } },
    ] },
    { question: "Can you check the status of {order}?", replies: [
      { answer: "{order} shipped yesterday and is on its way with DHL. It should reach you within two days.", order: { status: "shipped", shipped: "yesterday", carrier: "DHL", eta_days: 2 } },
      { answer: "{order} is packed and leaves our warehouse tomorrow morning. You'll get a tracking email as soon as DHL scans it.", order: { status: "packed", ships: "tomorrow morning", carrier: "DHL", tracking_email: "on first scan" } },
    ] },
    { question: "Order {order} says delivered but nothing came.", replies: [
      { answer: "DHL marked {order} as handed to the front desk at 10:42. If nobody there has it, reply here and we'll report it as missing.", order: { status: "delivered", carrier: "DHL", handed_to: "front desk", delivered_at: "10:42" } },
    ] },
    { question: "Has {order} shipped yet?", replies: [
      { answer: "Not yet: {order} is packed and leaves our warehouse tomorrow morning. You'll get a tracking email as soon as DHL scans it.", order: { status: "packed", ships: "tomorrow morning", carrier: "DHL", tracking_email: "on first scan" } },
      { answer: "Yes, {order} shipped yesterday with DHL. It should reach you within two days.", order: { status: "shipped", shipped: "yesterday", carrier: "DHL", eta_days: 2 } },
    ] },
    { question: "I need the tracking link for {order}.", replies: [
      { answer: "Here is the tracking link for {order}: https://track.example.com/{order}. It should reach you within two days.", order: { status: "shipped", carrier: "DHL", tracking_url: "https://track.example.com/{order}", eta_days: 2 } },
    ] },
  ],
  refund: [
    { question: "I want my money back for {order}, it arrived broken.", replies: [{
      answer: `I'm sorry {order} arrived broken, so I've refunded it in full. ${REFUND_TIME}`,
      order: { status: "delivered", carrier: "DHL" }, refund: { reason: "arrived_broken", amount: "full" },
    }] },
    { question: "Please refund {order}, I ordered the wrong size.", replies: [{
      answer: `I've refunded {order} in full, and the label for sending it back is in your confirmation email. ${REFUND_TIME}`,
      order: { status: "delivered", carrier: "DHL", return_window: "open" }, refund: { reason: "wrong_size", amount: "full", result: { return_label: "in confirmation email" } },
    }] },
    { question: "Refund {order} - it never showed up and I'm tired of waiting.", replies: [{
      answer: `I'm sorry {order} never reached you: DHL lists it as lost, so I've refunded it in full. ${REFUND_TIME}`,
      order: { status: "lost_in_transit", carrier: "DHL" }, refund: { reason: "never_arrived", amount: "full" },
    }] },
    { question: "Can I get a refund on {order}? Changed my mind.", replies: [{
      answer: `Yes, {order} can still be returned, so I've refunded it in full and put the return label in your confirmation email. ${REFUND_TIME}`,
      order: { status: "delivered", carrier: "DHL", return_window: "open" }, refund: { reason: "changed_mind", amount: "full", result: { return_label: "in confirmation email" } },
    }] },
    { question: "{order} was charged twice, please refund one of them.", replies: [{
      answer: `You're right, {order} was charged twice, and I've refunded the second charge. ${REFUND_TIME}`,
      order: { status: "delivered", carrier: "DHL", charges: 2 }, refund: { reason: "charged_twice", amount: "duplicate_charge" },
    }] },
  ],
  account: [
    { question: "I can't sign in after resetting my password.", replies: [{
      answer: "Your account was locked after too many sign-in attempts, and I've unlocked it. Please sign in with your new password.",
      account: { change: { sign_in: "unlock" }, result: { was_locked: true, lock_reason: "too many sign-in attempts", sign_in: "unlocked" } },
    }] },
    { question: "Please update my shipping address to the new office.", replies: [{
      answer: "Done, your shipping address is now the new office saved on your account. Orders that haven't shipped yet will go there too.",
      account: { change: { shipping_address: "new office" }, result: { shipping_address: "new office", applies_to: "new and unshipped orders" } },
    }] },
    { question: "Can you cancel my subscription at the end of this month?", replies: [{
      answer: "Done, your subscription ends on the last day of this month and won't renew. You keep full access until then.",
      account: { change: { subscription: "cancel at end of month" }, result: { subscription: "ends at end of month", renews: false, access_until: "end of month" } },
    }] },
    { question: "I was charged after cancelling. Can you look into it?", replies: [{
      answer: "I found the charge made after you cancelled and sent it to our billing team to be refunded. They'll email you within one business day.",
      account: { change: { billing_review: "charge after cancelling" }, result: { charge_after_cancelling: true, sent_to: "billing team", reply_within: "1 business day" } },
    }] },
  ],
  escalate: [
    { question: "This is the third time I've asked. I need to speak to a person about {order}.", replies: [{
      answer: "I'm sorry you've had to ask three times. I've opened a ticket about {order}, and a person from our team will contact you within the hour.",
      article: { title: "When to hand over to a person", text: "Hand over when a customer asks for a person or has asked before. Include the full history in the ticket." },
      ticket: { assignee: "senior support", reply_within: "1 hour" },
    }] },
    { question: "Your last answer was wrong and it cost us a day. Please escalate.", replies: [{
      answer: "I'm sorry our last answer was wrong and cost you a day. I've escalated this to senior support with the full history, and they'll contact you within the hour.",
      article: { title: "When an answer was wrong", text: "Apologise, then escalate to senior support with the full history." },
      ticket: { assignee: "senior support", history: "attached", reply_within: "1 hour" },
    }] },
    { question: "We need a written confirmation of the outage credit for our records.", replies: [{
      answer: "I've asked our billing team to send you a written confirmation of the outage credit. It will arrive by email within one business day.",
      article: { title: "Outage credits", text: "The billing team confirms outage credits in writing, by email." },
      ticket: { assignee: "billing team", reply_within: "1 business day" },
    }] },
  ],
  onboarding: [
    { question: "I just signed up. How do I send my first trace?", replies: [{
      answer: "Install the SDK, set your key as UNCOIL_API_KEY and call init() once when your app starts. Then run your agent, and the trace shows up on the Tracing page within a few seconds.",
      article: { title: "Send your first trace", text: "Install the SDK, set UNCOIL_API_KEY, call init() once at startup and run your agent. The trace appears on the Tracing page within seconds." },
    }] },
    { question: "Which SDK should I install for a Python agent?", replies: [{
      answer: "Install the Python SDK with pip install uncoil-sdk, then call uncoil.init() once when your app starts. It records OpenAI, Anthropic and LangChain calls from there.",
      article: { title: "Python SDK", text: "pip install uncoil-sdk, then uncoil.init() once at startup. OpenAI, Anthropic and LangChain calls are recorded without wrapping." },
    }] },
    { question: "Where do I put my API key?", replies: [{
      answer: "Set it as the UNCOIL_API_KEY environment variable where your agent runs. Keep it out of your code and out of git.",
      article: { title: "Your API key", text: "The SDK reads UNCOIL_API_KEY from the environment. Never commit the key." },
    }] },
    { question: "How long until my first run shows up?", replies: [{
      answer: "Usually a few seconds after your agent makes its first call. If nothing shows up after a minute, check that UNCOIL_API_KEY is set where the agent runs.",
      article: { title: "My first run is missing", text: "Runs appear within seconds. If not, check that UNCOIL_API_KEY is set in the environment the agent runs in." },
    }] },
  ],
};

/** Puts the run's order number into a reply and its facts. */
export function withOrder<T>(value: T, order: string): T {
  return JSON.parse(JSON.stringify(value).replaceAll("{order}", order)) as T;
}
