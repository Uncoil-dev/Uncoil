import Link from "next/link";

import { DEMO_DAILY_BUDGET_USD, demoAlertHistory, demoNow } from "@/lib/demo/demo-queries";
import { DemoHeader, Page, Table, panel, tracingLink } from "@/components/demo/demo-ui";

export const dynamic = "force-dynamic";

const when = (ms: number) => new Date(ms).toLocaleString("en", { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function DemoAlertsPage() {
  const now = demoNow();
  const rules = [
    { name: "Refund tool failing", rule: "issue_refund errors > 25% over 24 h, 20+ runs", channel: "Slack #support-ops", href: tracingLink("toolName=issue_refund&status=error&range=30d") },
    { name: "Error rate above 30%", rule: "any agent, production, 1 h, 30+ runs", channel: "Email · on-call", href: tracingLink("status=error&environment=production&range=7d") },
    { name: "Slow answers", rule: "p95 latency > 25 s, production, 1 h, 30+ runs", channel: "Email · on-call", href: tracingLink("range=24h&sort=latency&dir=desc") },
    { name: `Daily spend over $${DEMO_DAILY_BUDGET_USD}`, rule: `total cost > $${DEMO_DAILY_BUDGET_USD} per day`, channel: "Webhook · finance", href: "/demo/project/costs" },
  ];
  const history = demoAlertHistory(now);
  const firing = new Set(history.filter((alert) => alert.resolvedMs === null).map((alert) => alert.rule));
  return (
    <Page>
      <DemoHeader title="Alerts"><Link href="/sign-up" className="flex h-7 items-center bg-[#F4D44D] px-3 text-xs font-medium !text-[#0B0D10] hover:bg-[#fff4b5]">New alert</Link></DemoHeader>
      <div className="space-y-4 p-4">
        <section className={panel}>
          <div className="border-b border-[#1F242C] px-3 py-2 text-xs font-medium">Rules</div>
          <Table head={["Name", "Condition", "Sends to", "Status"]} rows={rules.map((r) => [
            <Link key="n" href={r.href} className="!text-[#8AB4FF] hover:underline">{r.name}</Link>,
            <span key="c" className="font-mono text-[#8B93A1]">{r.rule}</span>, <span key="s" className="text-[#C9CED6]">{r.channel}</span>,
            firing.has(r.name)
              ? <span key="t" className="inline-flex items-center gap-1.5 text-[#FF8A8A]"><span className="size-1.5 rounded-full bg-[#FF8A8A]" />Firing</span>
              : <span key="t" className="inline-flex items-center gap-1.5 text-[#5BE3A0]"><span className="size-1.5 rounded-full bg-[#5BE3A0]" />Healthy</span>,
          ])} />
        </section>
        <section className={panel}>
          <div className="border-b border-[#1F242C] px-3 py-2 text-xs font-medium">Recent alerts</div>
          <Table head={["Rule", "Fired", "Resolved", "What happened"]} rows={history.map((h) => [
            <span key="r" className="text-[#E6E9EE]">{h.rule}</span>, <span key="f" className="font-mono text-[#FF8A8A]">{when(h.firedMs)}</span>, <span key="v" className="font-mono text-[#8B93A1]">{h.resolvedMs === null ? "still firing" : when(h.resolvedMs)}</span>, <span key="d" className="text-[#8B93A1]">{h.detail}</span>,
          ])} />
        </section>
      </div>
    </Page>
  );
}
