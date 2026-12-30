import { plans } from "./pricing-plans.ts";
import { BACKUP_DAYS } from "./data-locations.ts";
import { PLAN_RETENTION_DAYS } from "./retention.ts";

/** One plain statement and the page that backs it up. */
export type Statement = { text: string; proof: { label: string; href: string } };

/** A limit: a short name for it, then the plain statement and its source. */
export type Limit = Statement & { title: string };

const price = plans.map((p) => `${p.name} is $${p.monthly}${p.monthly === 0 ? "" : " a month"}.`).join(" ");
const keep = plans.map((p) => `${PLAN_RETENTION_DAYS[p.id]} days on ${p.name}`).join(", ");

export const sections: readonly { title: string; items: readonly Statement[] }[] = [
  {
    title: "Pricing",
    items: [
      { text: `Prices are public. ${price}`, proof: { label: "Pricing", href: "/pricing" } },
      { text: "You buy Free, Pro and Team yourself on the pricing page. No call is needed.", proof: { label: "Pricing", href: "/pricing" } },
      { text: "Enterprise is arranged by email.", proof: { label: "Contact", href: "/contact" } },
    ],
  },
  {
    title: "Code and license",
    items: [
      { text: "The code is public on GitHub and licensed MIT.", proof: { label: "Source code", href: "https://github.com/Uncoil-dev/Uncoil" } },
    ],
  },
  {
    title: "Where data is stored",
    items: [
      { text: "In the EU region, account data is in Ireland. Traces, the queue and the cache are on a server we run in Lauterbourg, France.", proof: { label: "Security: data locations", href: "/security#data" } },
      { text: "A span stays in the EU from the moment it reaches Uncoil until it is stored. Emails, payments, sign-in protection and optional site analytics use services outside the EU, and the list names them.", proof: { label: "Security: data locations", href: "/security#data" } },
      { text: "Uncoil Cloud runs in the EU region. A US region is not offered yet.", proof: { label: "Docs: data regions", href: "/docs/data-regions" } },
    ],
  },
  {
    title: "Export and deletion",
    items: [
      { text: "A project admin can download one JSON file with a project's traces, scores, alerts, comments, prompts and datasets.", proof: { label: "Security: your data", href: "/security#deletion" } },
      { text: "A project admin can delete a project. Its traces and records are removed and its API key stops working.", proof: { label: "Security: your data", href: "/security#deletion" } },
      { text: `Backups are not kept past ${BACKUP_DAYS} days. For a whole account, email privacy@uncoil.dev.`, proof: { label: "Security: your data", href: "/security#deletion" } },
    ],
  },
  {
    title: "Support",
    items: [
      { text: "Questions go to hello@uncoil.dev or the form on the contact page. Security reports go to security@uncoil.dev.", proof: { label: "Contact", href: "/contact" } },
      { text: "Live service status is public.", proof: { label: "Status", href: "/status" } },
      { text: "The privacy policy is public.", proof: { label: "Privacy", href: "/privacy" } },
      { text: "The terms of service are public.", proof: { label: "Terms", href: "/terms" } },
    ],
  },
];

export const notDoing: readonly Limit[] = [
  { title: "Keep traces past your plan", text: `Uncoil deletes traces older than your plan's retention once a day: ${keep}. Backups roll off within ${BACKUP_DAYS} days.`, proof: { label: "Security: your data", href: "/security#deletion" } },
  { title: "Store your API keys as text", text: "Uncoil does not store your project API keys in plain text. It keeps a hash.", proof: { label: "Security", href: "/security" } },
  { title: "Put keys or billing in exports", text: "Uncoil does not include API keys or billing details in a data download.", proof: { label: "Security: your data", href: "/security#deletion" } },
  { title: "Block calls unless you say so", text: "Runtime policies only watch by default. They block calls only if you turn on enforce mode. If the cost check fails, the call goes through.", proof: { label: "Security", href: "/security" } },
  { title: "Move traces out of the EU", text: "Uncoil does not store traces outside the EU. Two things from your runs do go to a service outside it: the error text in alert and failure emails, and the end user named in budget emails. If you add your own AI key, the text an AI feature needs goes to the company you picked. The list names the services we use. If you connect Slack, a webhook or GitHub, alerts go there too, and they can include error text.", proof: { label: "Security: data locations", href: "/security#data" } },
];
