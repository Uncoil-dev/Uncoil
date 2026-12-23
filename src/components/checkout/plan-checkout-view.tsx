import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CheckoutShell } from "./checkout-shell";
import { H3, LABEL, primary, secondary } from "@/components/marketing/home/ui";

export type CheckoutAction =
  | { kind: "link"; href: string; label: string }
  | { kind: "button"; onClick: () => void; disabled?: boolean; label: string };

/** The one screen between pricing and Stripe: what is being bought, and either a progress line or the next action. */
export function PlanCheckoutView({ planName, interval, heading, total, per, spans, projects, message, busy, action }: {
  planName: string;
  interval: string;
  heading: string;
  total: string;
  per: string;
  spans: string;
  projects: string;
  message: string;
  busy: boolean;
  action: CheckoutAction;
}) {
  return (
    <CheckoutShell>
      <p className={`${LABEL} text-black/60`}>Uncoil {planName} · {interval}</p>
      <h1 className={`${H3} mt-5`} aria-live="polite">{heading}</h1>

      <dl className="mt-8 grid grid-cols-3 border-2 border-black bg-[#eceae3] shadow-[5px_5px_0_0_#090909] [&>div]:border-black [&>div]:p-4 [&>div:not(:last-child)]:border-r-2">
        <Fact label="Price" value={total} sub={`${per}, plus any tax`} />
        <Fact label="Spans" value={spans} sub="a month, shared" />
        <Fact label="Covers" value={projects} sub="projects" />
      </dl>

      <p className="mt-6 text-sm leading-6 text-black/70">{message}</p>

      {busy ? (
        <div className="mt-8 h-1.5 w-full overflow-hidden bg-black/10" role="progressbar" aria-label="Opening Stripe">
          <div className="h-full w-1/3 bg-black motion-safe:animate-pulse" />
        </div>
      ) : (
        <div className="mt-8 flex flex-wrap gap-4">
          {action.kind === "link" ? (
            <Link href={action.href} className={primary("cream")}>{action.label} <ArrowRight className="size-4" aria-hidden="true" /></Link>
          ) : (
            <button type="button" onClick={action.onClick} disabled={action.disabled} className={primary("cream")}>{action.label} <ArrowRight className="size-4" aria-hidden="true" /></button>
          )}
          <Link href="/pricing" className={secondary("cream")}>Back to pricing</Link>
        </div>
      )}

      <p className="mt-10 font-mono text-[10px] uppercase tracking-[0.12em] text-black/50">Card details go to Stripe, never to Uncoil · Cancel any time</p>
    </CheckoutShell>
  );
}

function Fact({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div>
      <dt className={`${LABEL} text-black/55`}>{label}</dt>
      <dd className="mt-2 font-pixel text-2xl leading-none tracking-[-0.05em]">{value}</dd>
      <dd className="mt-1 font-mono text-[11px] text-black/60">{sub}</dd>
    </div>
  );
}
